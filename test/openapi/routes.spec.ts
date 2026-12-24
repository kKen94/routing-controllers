import { IsString } from '@kken94/class-validator';
import { Controller, Get, getMetadataArgsStorage, JsonController, Param, Post, RoutePrefix } from '../../src';
import { OpenAPI, ResponseSchema, routingControllersToSpec, type SkippedAction } from '../../src/openapi';
import { summaryOf, tagOf } from '../../src/openapi/utils/words.util';
import { drivers, strictServers } from '../utilities/drivers';
import { listen } from '../utilities/listen';
import { documentOf, operationsById, responseOf } from '../utilities/openapi';

class ItemDto {
  @IsString()
  name: string;
}

describe('routes of the document', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  describe('inheritance', () => {
    it('documents the actions of a base class for each controller that extends it', async () => {
      abstract class CrudController {
        @Get('/:id')
        @ResponseSchema(ItemDto)
        getOne(@Param('id') id: number) {
          return id;
        }
      }
      @JsonController('/items')
      class ItemsController extends CrudController {}
      @JsonController('/others')
      class OthersController extends CrudController {}

      const document = await documentOf({ controllers: [ItemsController, OthersController] });

      expect(Object.keys(operationsById(document))).toEqual(['ItemsController.getOne', 'OthersController.getOne']);
      expect(document.paths?.['/others/{id}']?.get).toMatchObject({
        tags: ['Others'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'number' } }],
        responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/ItemDto' } } } } },
      });
    });

    it('takes each kind of entry of an action from the nearest class that has it', async () => {
      abstract class BaseController {
        @Get('/:id')
        @OpenAPI({ description: 'From the base class' })
        @ResponseSchema(ItemDto)
        getOne(@Param('id') id: number) {
          return id;
        }
      }
      @JsonController('/items')
      class ItemsController extends BaseController {
        @OpenAPI({ summary: 'From the subclass' })
        override getOne(id: number) {
          return id;
        }
      }

      const operation = operationsById(await documentOf({ controllers: [ItemsController] }))['ItemsController.getOne'];

      // The subclass's @OpenAPI() replaces the base class's, and the base class's @ResponseSchema() still applies.
      expect(operation?.summary).toBe('From the subclass');
      expect(operation?.description).toBeUndefined();
      expect(responseOf(operation, '200').content?.['application/json']).toEqual({
        schema: { $ref: '#/components/schemas/ItemDto' },
      });
    });

    it('inherits the class decorators of the nearest class that has them', async () => {
      @OpenAPI({ security: [{ basicAuth: [] }] })
      abstract class SecuredController {
        @Get('/')
        list() {
          return;
        }
      }
      @JsonController('/plain')
      class PlainController extends SecuredController {}
      @JsonController('/own')
      @OpenAPI({ description: 'Its own' })
      class OwnController extends SecuredController {}

      const operations = operationsById(
        await documentOf(
          { controllers: [PlainController, OwnController] },
          { document: { components: { securitySchemes: { basicAuth: { type: 'http', scheme: 'basic' } } } } },
        ),
      );

      expect(operations['PlainController.list']?.security).toEqual([{ basicAuth: [] }]);
      expect(operations['OwnController.list']?.security).toBeUndefined();
      expect(operations['OwnController.list']?.description).toBe('Its own');
    });
  });

  describe('paths', () => {
    it('gives each combination of optional groups a path, and its variants numbered operationIds', async () => {
      @JsonController('/a')
      class GroupsController {
        @Get('{/:b{/:c}}')
        nested() {
          return;
        }

        @Get('/report{.:format}')
        report() {
          return;
        }
      }

      const document = await documentOf({ controllers: [GroupsController] });

      expect(Object.entries(document.paths ?? {}).map(([path, item]) => [path, item.get?.operationId])).toEqual([
        ['/a', 'GroupsController.nested'],
        ['/a/{b}', 'GroupsController.nested_1'],
        ['/a/{b}/{c}', 'GroupsController.nested_2'],
        ['/a/report', 'GroupsController.report'],
        ['/a/report.{format}', 'GroupsController.report_1'],
      ]);
    });

    // Both routers accept sibling groups, and bind a request of one segment to the first group.
    it('documents sibling optional groups as the routers bind them', async () => {
      @JsonController('/archive')
      class SiblingController {
        @Get('{/:year}{/:month}')
        get(
          @Param('year', { required: false }) year?: string,
          @Param('month', { required: false }) month?: string,
        ): unknown {
          return { year: year ?? null, month: month ?? null };
        }
      }

      const document = await documentOf({ controllers: [SiblingController] });

      expect(Object.entries(document.paths ?? {}).map(([path, item]) => [path, item.get?.operationId])).toEqual([
        ['/archive', 'SiblingController.get'],
        ['/archive/{year}', 'SiblingController.get_1'],
        ['/archive/{year}/{month}', 'SiblingController.get_2'],
      ]);
      for (const [, create] of drivers) {
        const server = await listen(create({ controllers: [SiblingController] }));
        expect(await (await fetch(`${server.url}/archive/2026`)).json()).toEqual({ year: '2026', month: null });
        expect(await (await fetch(`${server.url}/archive/2026/12`)).json()).toEqual({ year: '2026', month: '12' });
        await server.close();
      }
    });

    it('documents the path that an optional parameter leaves, down to its slash', async () => {
      @JsonController('/files')
      class FileController {
        @Get('/{:name}')
        get(@Param('name', { required: false }) name?: string): unknown {
          return { name: name ?? null };
        }
      }

      const document = await documentOf({ controllers: [FileController] });

      expect(Object.keys(document.paths ?? {})).toEqual(['/files/', '/files/{name}']);
      for (const [, create] of drivers) {
        const server = await listen(create({ controllers: [FileController] }));
        expect(await (await fetch(`${server.url}/files/`)).json()).toEqual({ name: null });
        expect(await (await fetch(`${server.url}/files/a`)).json()).toEqual({ name: 'a' });
        await server.close();
      }
    });

    it('describes a wildcard as a parameter of one or more segments', async () => {
      @JsonController('/files')
      class FilesController {
        @Get('/*path')
        file() {
          return;
        }
      }

      const document = await documentOf({ controllers: [FilesController] });

      expect(document.paths?.['/files/{path}']?.get?.parameters).toEqual([
        {
          name: 'path',
          in: 'path',
          description: 'One or more segments of the path.',
          required: true,
          schema: { type: 'string' },
        },
      ]);
    });

    it('percent-encodes the escaped braces of a route, and describes an empty group once', async () => {
      @JsonController('/a')
      class BracesController {
        @Get('/\\{literal\\}')
        literal() {
          return;
        }

        @Get('/empty{}')
        empty() {
          return;
        }
      }

      const document = await documentOf({ controllers: [BracesController] });

      expect(Object.keys(document.paths ?? {})).toEqual(['/a/%7Bliteral%7D', '/a/empty']);
    });

    it('describes a parameter that a route repeats once', async () => {
      @JsonController('/a')
      class RepeatController {
        @Get('/:id/b/:id')
        repeat() {
          return;
        }
      }

      const document = await documentOf({ controllers: [RepeatController] });

      expect(document.paths?.['/a/{id}/b/{id}']?.get?.parameters).toEqual([
        { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
      ]);
    });

    it('gives a base route without a leading slash the path that the routers serve', async () => {
      @JsonController('users')
      class UsersController {
        @Get('/:id')
        get(@Param('id') id: string) {
          return id;
        }
      }

      const document = await documentOf({ controllers: [UsersController], routePrefix: '/api' });

      expect(Object.keys(document.paths ?? {})).toEqual(['/api/users/{id}']);
    });

    it('puts the prefixes of the class and of its ancestors in front of the base route, with their parameters', async () => {
      @RoutePrefix('/tenants/:tenant')
      abstract class TenantController {}
      @RoutePrefix('billing')
      abstract class BillingController extends TenantController {}
      @JsonController('/invoices')
      class InvoicesController extends BillingController {
        @Get('/:id')
        getOne(@Param('tenant') tenant: string, @Param('id') id: number) {
          return [tenant, id];
        }
      }

      const document = await documentOf({ controllers: [InvoicesController], routePrefix: '/api' });

      expect(Object.keys(document.paths ?? {})).toEqual(['/api/tenants/{tenant}/billing/invoices/{id}']);
      expect(operationsById(document)['InvoicesController.getOne']?.parameters).toEqual([
        { name: 'tenant', in: 'path', required: true, schema: { type: 'string' } },
        { name: 'id', in: 'path', required: true, schema: { type: 'number' } },
      ]);
    });

    it('throws the error of the servers for a prefix of a class that has a slash but not in front', () => {
      @RoutePrefix('api/admin')
      abstract class AdminController {}
      @JsonController('/users')
      class UsersController extends AdminController {}

      const error = new TypeError(
        "The route prefix 'api/admin' of AdminController must start with '/', as '/api/admin'.",
      );
      expect(() => routingControllersToSpec({ controllers: [UsersController] })).toThrow(error);
      for (const [, create] of drivers) expect(() => create({ controllers: [UsersController] })).toThrow(error);
    });

    it('documents the root as /, and under a prefix as the prefix, with the slash that the base route has', async () => {
      @Controller()
      class RootController {
        @Get()
        root() {
          return;
        }
      }
      @Controller('/')
      class RootSlashController {
        @Get('')
        root() {
          return;
        }
      }
      @Controller('//')
      class RootSlashesController {
        @Get()
        root() {
          return;
        }
      }

      for (const [controller, prefixed] of [
        [RootController, '/api'],
        [RootSlashController, '/api/'],
        [RootSlashesController, '/api/'],
      ] as const) {
        const controllers = [controller];
        expect(Object.keys((await documentOf({ controllers })).paths ?? {})).toEqual(['/']);
        expect(Object.keys((await documentOf({ controllers, routePrefix: '/api' })).paths ?? {})).toEqual([prefixed]);
      }
    });

    it('skips and reports the routes that no OpenAPI path describes', async () => {
      @Controller()
      class SkippedController {
        @Get(/^\/regexp$/)
        regexp() {
          return;
        }

        @Get('/kept')
        kept() {
          return;
        }
      }

      const controllers = [SkippedController];
      const skipped: SkippedAction[] = [];

      const document = await documentOf({ controllers }, { onSkip: action => skipped.push(action) });

      expect(Object.keys(document.paths ?? {})).toEqual(['/kept']);
      expect(skipped).toEqual([
        {
          controller: SkippedController,
          method: 'regexp',
          reason: 'its route is a regular expression, which an OpenAPI path cannot express',
        },
      ]);
      // Without onSkip, the routes are skipped all the same.
      expect(Object.keys(routingControllersToSpec({ controllers }).paths ?? {})).toEqual(['/kept']);
    });

    // The servers stop at startup on a route that does not start with a slash once the base route is in front of it,
    // which no request reaches, with or without a prefix: the routers would glue it to the prefix, as /apiapi/users.
    it('throws the error of the servers for a route that does not start with a slash once composed', () => {
      @Controller('api/users')
      class NestedController {
        @Get('/:id')
        one() {
          return;
        }
      }
      // The trailing slash that the base route loses does not give it a leading one.
      @Controller('api/users/')
      class NestedSlashController {
        @Get('/:id')
        one() {
          return;
        }
      }

      for (const controller of [NestedController, NestedSlashController]) {
        const error = new TypeError(
          `The route 'api/users/:id' of ${controller.name}.one must start with '/': give the base route of the ` +
            'controller and the route of the action their leading slash.',
        );
        for (const routePrefix of [undefined, '/api']) {
          expect(() => routingControllersToSpec({ routePrefix, controllers: [controller] })).toThrow(error);
          for (const [, create] of drivers) {
            expect(() => create({ routePrefix, controllers: [controller] })).toThrow(error);
          }
        }
      }
    });

    // The document leaves the regular expression routes out, but a server with one of these does not start.
    it('throws the error of the servers for a regular expression route without its leading slash', () => {
      @Controller('api/users')
      class NestedController {
        @Get(/^\/(\d+)$/)
        one() {
          return;
        }
      }
      @Controller()
      class AnchoredController {
        @Get(/^users$/)
        list() {
          return;
        }
      }
      @Controller()
      class UnanchoredController {
        @Get(/users/)
        list() {
          return;
        }
      }
      const nested = new TypeError(
        "The base route 'api/users' of NestedController.one must start with '/', as '/api/users': a regular expression " +
          'route matches the base route of its controller as plain text, and without its slash it would answer no ' +
          'request.',
      );
      const anchored = new TypeError(
        "The route /^users$/ of AnchoredController.list must start with '/', as /^\\/users$/: every path has a slash at " +
          'its start, and after the routePrefix, so that without its slash the route would answer no request.',
      );
      // Without a prefix in front of it, this one is searched for anywhere in the path.
      const unanchored = new TypeError(
        "The route /users/ of UnanchoredController.list must start with '/', as /\\/users/: every path has a slash at " +
          'its start, and after the routePrefix, so that without its slash the route would answer no request.',
      );

      for (const [controller, routePrefix, error] of [
        [NestedController, undefined, nested],
        [NestedController, '/api', nested],
        [AnchoredController, undefined, anchored],
        [AnchoredController, 'api/', anchored],
        [UnanchoredController, 'api/', unanchored],
      ] as const) {
        expect(() => routingControllersToSpec({ routePrefix, controllers: [controller] })).toThrow(error);
        for (const [, create] of drivers) {
          expect(() => create({ routePrefix, controllers: [controller] })).toThrow(error);
        }
      }
      expect(routingControllersToSpec({ controllers: [UnanchoredController] }).paths).toEqual({});
      for (const [, create] of drivers) expect(() => create({ controllers: [UnanchoredController] })).not.toThrow();
    });

    // The servers drop the trailing slashes of a base route in front of a route that starts with a slash, as they drop
    // those of the prefix, and keep one in front of the empty route: the document describes the routes that they
    // register, the only paths that a strict router answers.
    it('keeps one slash between a base route and a route, and one after a base route alone, as the servers do', async () => {
      @JsonController('/users/')
      class UsersController {
        @Get('/list')
        list() {
          return { action: 'list' };
        }

        @Get()
        all() {
          return { action: 'all' };
        }

        @Post('/')
        create() {
          return { action: 'create' };
        }

        @Get(/^(?<name>[a-z]+)$/)
        named() {
          return { action: 'named' };
        }
      }
      @JsonController('/')
      class RootController {
        @Get()
        root() {
          return { action: 'root' };
        }
      }
      @JsonController('//')
      class HealthController {
        @Get('/health')
        health() {
          return { action: 'health' };
        }
      }
      @JsonController('teams//')
      class TeamsController {
        @Get('/list')
        list() {
          return { action: 'teams' };
        }
      }
      @JsonController('/accounts/:id/')
      class AccountsController {
        @Get('/posts')
        posts(@Param('id') id: string) {
          return { action: 'posts', id };
        }
      }
      const controllers = [UsersController, RootController, HealthController, TeamsController, AccountsController];

      for (const [routePrefix, prefix] of [
        [undefined, ''],
        ['/api', '/api'],
        ['api/', '/api'],
      ] as const) {
        const document = await documentOf({ routePrefix, controllers });
        expect(Object.entries(document.paths ?? {}).map(([path, item]) => [path, Object.keys(item)])).toEqual([
          [`${prefix}/users/list`, ['get']],
          [`${prefix}/users/`, ['get', 'post']],
          [`${prefix}/`, ['get']],
          [`${prefix}/health`, ['get']],
          [`${prefix}/teams/list`, ['get']],
          [`${prefix}/accounts/{id}/posts`, ['get']],
        ]);
      }
      // Both drivers answer the paths of the document, with a default router and with a strict one.
      const factories = [...drivers.map(([, create]) => create), ...strictServers.map(([, , create]) => create)];
      for (const create of factories) {
        const server = await listen(create({ routePrefix: '/api', controllers }));
        expect(await (await fetch(`${server.url}/api/users/list`)).json()).toEqual({ action: 'list' });
        expect(await (await fetch(`${server.url}/api/users/`)).json()).toEqual({ action: 'all' });
        const created = await fetch(`${server.url}/api/users/`, { method: 'POST' });
        expect(await created.json()).toEqual({ action: 'create' });
        expect(await (await fetch(`${server.url}/api/`)).json()).toEqual({ action: 'root' });
        expect(await (await fetch(`${server.url}/api/health`)).json()).toEqual({ action: 'health' });
        expect(await (await fetch(`${server.url}/api/teams/list`)).json()).toEqual({ action: 'teams' });
        expect(await (await fetch(`${server.url}/api/accounts/7/posts`)).json()).toEqual({ action: 'posts', id: '7' });
        expect(await (await fetch(`${server.url}/api/users/abc`)).json()).toEqual({ action: 'named' });
        await server.close();
      }
    });

    it('documents each form of an optional part that gives the route its slash under no base route', async () => {
      @Controller()
      class RootController {
        @Get('{/:id}')
        one(@Param('id', { required: false }) id?: string) {
          return id;
        }
      }

      const document = await documentOf({ controllers: [RootController] });

      expect(Object.keys(document.paths ?? {})).toEqual(['/', '/{id}']);
    });

    // The servers stop at startup on such a route, which the routers would glue to the base route of its controller,
    // as /userslist, even when the base route ends with a slash, which it loses: the document of a server that cannot
    // start is refused with the same error.
    it('throws the error of the servers for the route of an action without its leading slash', () => {
      @JsonController('/users')
      class UsersController {
        @Get('list')
        list() {
          return;
        }
      }
      @JsonController('/users/')
      class SlashController {
        @Get('list')
        list() {
          return;
        }
      }

      for (const controller of [UsersController, SlashController]) {
        const error = new TypeError(
          `The route 'list' of ${controller.name}.list must start with '/', as '/list': the route of an action is ` +
            'appended to the base route of its controller as written, so that without its slash it would be glued to it.',
        );
        expect(() => routingControllersToSpec({ controllers: [controller] })).toThrow(error);
        for (const [, create] of drivers) {
          expect(() => create({ controllers: [controller] })).toThrow(error);
        }
      }
    });

    it('rejects two actions whose paths differ only in a trailing slash', () => {
      @JsonController('/users')
      class SlashController {
        @Get('/')
        withSlash() {
          return;
        }

        @Get()
        withoutSlash() {
          return;
        }
      }

      expect(() => routingControllersToSpec({ controllers: [SlashController] })).toThrow(
        new TypeError(
          'SlashController.withSlash (GET /users/) and SlashController.withoutSlash (GET /users) answer the same ' +
            'requests, and the document can describe only one of them: change or remove one of the routes.',
        ),
      );
    });

    it('rejects them at the end of a longer path too, and only there', () => {
      @JsonController('/users')
      class UserController {
        @Get('/all')
        all() {
          return;
        }
      }

      @JsonController('/users')
      class SlashController {
        @Get('/all/')
        all() {
          return;
        }
      }

      @JsonController('/usersall')
      class OneWordController {
        @Get()
        all() {
          return;
        }
      }

      expect(() => routingControllersToSpec({ controllers: [UserController, SlashController] })).toThrow(
        'UserController.all (GET /users/all) and SlashController.all (GET /users/all/) answer the same requests',
      );
      expect(() => routingControllersToSpec({ controllers: [UserController, OneWordController] })).not.toThrow();
    });

    it('rejects an optional group that gives the path of another action', () => {
      @JsonController('/users')
      class GroupController {
        @Get('/')
        list() {
          return;
        }

        @Get('{/:id}')
        get() {
          return;
        }
      }

      expect(() => routingControllersToSpec({ controllers: [GroupController] })).toThrow(
        /GroupController\.list \(GET \/users\/\) and GroupController\.get \(GET \/users\) answer the same requests/,
      );
    });

    it('rejects paths of two controllers that differ only in the names of their parameters', () => {
      @JsonController('/a')
      class GetController {
        @Get('/:id')
        get() {
          return;
        }
      }
      @JsonController('/a')
      class PostController {
        @Post('/:key')
        post() {
          return;
        }
      }

      expect(() => routingControllersToSpec({ controllers: [GetController, PostController] })).toThrow(
        new TypeError(
          'The paths /a/{id} (GetController.get) and /a/{key} (PostController.post) differ only in the names of ' +
            'their parameters, which OpenAPI does not allow: give the parameters the same names.',
        ),
      );
    });

    it('rejects a path of the document option that differs from a generated one only in parameter names', () => {
      @JsonController('/a')
      class GetController {
        @Get('/:id')
        get() {
          return;
        }
      }

      expect(() =>
        routingControllersToSpec(
          { controllers: [GetController] },
          { document: { paths: { '/a/{key}': { summary: 'Added by hand' } } } },
        ),
      ).toThrow(
        new TypeError(
          'The paths /a/{id} (GetController.get) and /a/{key} (the document option) differ only in the names of ' +
            'their parameters, which OpenAPI does not allow: give the parameters the same names.',
        ),
      );
    });
  });

  describe('operationIds', () => {
    it('takes the operationId from the operationId option, with the numbered variants of optional groups', async () => {
      @JsonController('/users')
      class UsersController {
        @Get('{/:id}')
        getUser() {
          return;
        }
      }
      const seen: string[] = [];

      const document = await documentOf(
        { controllers: [UsersController] },
        {
          operationId: route => {
            seen.push(`${route.method} ${route.path}`);
            return route.action.method;
          },
        },
      );

      expect(Object.keys(operationsById(document))).toEqual(['getUser', 'getUser_1']);
      // The option names the action once, from its first path.
      expect(seen).toEqual(['get /users']);
    });

    it('rejects an operationId option that returns no string', () => {
      @JsonController('/users')
      class UsersController {
        @Get('/')
        list() {
          return;
        }
      }

      expect(() => routingControllersToSpec({ controllers: [UsersController] }, { operationId: () => '' })).toThrow(
        new TypeError("The operationId option returned the string '' for UsersController.list: return a string."),
      );
      expect(() =>
        routingControllersToSpec({ controllers: [UsersController] }, { operationId: () => 1 as unknown as string }),
      ).toThrow(new TypeError('The operationId option returned 1 for UsersController.list: return a string.'));
    });

    it('rejects two operations with one operationId', () => {
      @JsonController('/users')
      class UsersController {
        @Get('/')
        list() {
          return;
        }

        @Post('/')
        @OpenAPI({ operationId: 'UsersController.list' })
        create() {
          return;
        }
      }

      expect(() => routingControllersToSpec({ controllers: [UsersController] })).toThrow(
        new TypeError(
          "The operations GET /users/ and POST /users/ have the same operationId 'UsersController.list', which must " +
            'be unique: change one of them with @OpenAPI() or with the operationId option.',
        ),
      );
    });

    it('rejects an operationId option that gives two actions one operationId', () => {
      @JsonController('/users')
      class UsersController {
        @Get('/')
        list() {
          return;
        }

        @Post('/')
        create() {
          return;
        }
      }

      expect(() => routingControllersToSpec({ controllers: [UsersController] }, { operationId: () => 'same' })).toThrow(
        "The operations GET /users/ and POST /users/ have the same operationId 'same'",
      );
    });
  });

  describe('summaries and tags', () => {
    it('splits identifiers as 5.0.1 did with lodash', () => {
      expect(['getUserByID', 'getHTTPResponse', 'list2Users', 'getV2Items', 'getOAuth2Token'].map(summaryOf)).toEqual([
        'Get user by id',
        'Get http response',
        'List 2 users',
        'Get v 2 items',
        'Get o auth 2 token',
      ]);
      expect(
        ['UserPostsController', 'APIKeysController', 'OAuth2Controller', 'V2ItemsController', 'users_controller'].map(
          tagOf,
        ),
      ).toEqual(['User Posts', 'API Keys', 'O Auth 2', 'V 2 Items', 'Users Controller']);
    });

    it('keeps accents, and names a controller whose name gives no tag by its name', () => {
      expect(summaryOf('getÀccents')).toBe('Get àccents');
      expect(summaryOf('_listAll$')).toBe('List all');
      expect(tagOf('_User__PostsController')).toBe('User Posts');
      expect(tagOf('ÉtatsController')).toBe('États');
      expect(tagOf('Controller')).toBe('Controller');
      expect(tagOf('ControllersController')).toBe('Controllers');
    });
  });
});
