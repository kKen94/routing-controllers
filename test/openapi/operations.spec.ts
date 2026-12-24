import { Type } from '@kken94/class-transformer';
import { IsInt, IsOptional, IsString, ValidateNested } from '@kken94/class-validator';
import { JSONSchema } from '@kken94/class-validator/json-schema';
import {
  Authorized,
  Body,
  BodyParam,
  Controller,
  CookieParam,
  CookieParams,
  createParamDecorator,
  Get,
  getMetadataArgsStorage,
  HeaderParam,
  HeaderParams,
  HttpCode,
  JsonController,
  Param,
  Params,
  Post,
  QueryParam,
  QueryParams,
  RawBody,
  UploadedFile,
} from '../../src';
import {
  OpenAPI,
  ResponseSchema,
  routingControllersToSpec,
  type OpenApiRoute,
  type RequestBodyObject,
} from '../../src/openapi';
import { documentOf, JSON_ERROR_RESPONSES, operationsById } from '../utilities/openapi';

const SECURITY_SCHEMES = {
  document: { components: { securitySchemes: { bearerAuth: { type: 'http' as const, scheme: 'bearer' } } } },
};

describe('operations', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  describe('parameters', () => {
    it('describes the value of each parameter from what the server makes of it', async () => {
      class Filter {
        @IsString()
        text: string;
      }
      @JsonController('/search')
      class SearchController {
        @Get('/')
        search(
          @QueryParam('q') q: string,
          @QueryParam('since') since: Date,
          @QueryParam('flag') flag: boolean,
          @QueryParam('list') list: string[],
          @QueryParam('filter') filter: Filter,
          @QueryParam('filters', { type: Filter }) filters: Filter[],
          @QueryParam('any') anything: unknown,
          @CookieParam('locale', { required: false }) locale: string,
          @HeaderParam('X-Trace') trace: string,
        ) {
          return [q, since, flag, list, filter, filters, anything, locale, trace];
        }
      }

      const operations = operationsById(await documentOf({ controllers: [SearchController] }));
      const filter = { $ref: '#/components/schemas/Filter' };

      expect(operations['SearchController.search']?.parameters).toEqual([
        { name: 'q', in: 'query', required: false, schema: { type: 'string' } },
        { name: 'since', in: 'query', required: false, schema: { type: 'string', format: 'date-time' } },
        { name: 'flag', in: 'query', required: false, schema: { type: 'boolean' } },
        // An array without a class for its items.
        { name: 'list', in: 'query', required: false, schema: { type: 'array' } },
        // The server parses the value of a class, or of any, as JSON.
        { name: 'filter', in: 'query', required: false, content: { 'application/json': { schema: filter } } },
        {
          name: 'filters',
          in: 'query',
          required: false,
          content: { 'application/json': { schema: { type: 'array', items: filter } } },
        },
        { name: 'any', in: 'query', required: false, content: { 'application/json': { schema: {} } } },
        { name: 'locale', in: 'cookie', required: false, schema: { type: 'string' } },
        { name: 'X-Trace', in: 'header', required: false, schema: { type: 'string' } },
      ]);
    });

    it('describes the properties of @CookieParams() and of several @QueryParams(), the first of a name winning', async () => {
      class Range {
        @IsInt()
        from: number;
      }
      class PageQuery {
        @IsInt()
        page: number;

        @ValidateNested()
        @Type(() => Range)
        range: Range;
      }
      class SortQuery {
        @IsString()
        page: string;

        @IsOptional()
        @IsString()
        order: string;
      }
      class Cookies {
        @IsString()
        session: string;
      }
      @JsonController('/list')
      class ListController {
        @Get('/')
        list(@QueryParams() page: PageQuery, @QueryParams() sort: SortQuery, @CookieParams() cookies: Cookies) {
          return [page, sort, cookies];
        }
      }

      const operations = operationsById(await documentOf({ controllers: [ListController] }));

      expect(operations['ListController.list']?.parameters).toEqual([
        { name: 'page', in: 'query', required: true, schema: { type: 'integer' } },
        // The server parses a property of a class type as JSON.
        {
          name: 'range',
          in: 'query',
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/Range' } } },
        },
        { name: 'order', in: 'query', required: false, schema: { type: ['string', 'null'] } },
        { name: 'session', in: 'cookie', required: true, schema: { type: 'string' } },
      ]);
    });

    it('describes path parameters from @Param() first, then from the properties of @Params()', async () => {
      class PathParams {
        @IsInt()
        id: number;

        @IsInt()
        slug: number;

        // Every segment of a path has a value, whatever the class says.
        @IsOptional()
        @IsInt()
        page?: number;

        @IsString()
        notInPath: string;
      }
      class Filter {
        @IsInt()
        other: number;
      }
      @JsonController('/posts')
      class PostsController {
        // The query has a value of the same name, which says nothing of that of the path.
        @Get('/:id/:slug/:page/:other')
        get(@Params() params: PathParams, @Param('slug') slug: string, @QueryParams() filter: Filter) {
          return [params, slug, filter];
        }
      }

      const operations = operationsById(await documentOf({ controllers: [PostsController] }));

      expect(operations['PostsController.get']?.parameters).toEqual([
        { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
        { name: 'slug', in: 'path', required: true, schema: { type: 'string' } },
        { name: 'page', in: 'path', required: true, schema: { type: ['integer', 'null'] } },
        { name: 'other', in: 'path', required: true, schema: { type: 'string' } },
        { name: 'other', in: 'query', required: true, schema: { type: 'integer' } },
      ]);
    });

    it('describes a path parameter of a runtime class as a string, and a class without properties as none', async () => {
      @JSONSchema(() => ({ type: 'object' }))
      class Opaque {
        @IsString()
        hidden: string;
      }
      @JsonController('/n')
      class OpaqueController {
        // A runtime class such as Buffer has no schema, and a segment of a path is a string.
        @Get('/:id')
        get(@Param('id') id: Buffer, @QueryParams() opaque: Opaque) {
          return [id, opaque];
        }
      }

      const operations = operationsById(await documentOf({ controllers: [OpaqueController] }));

      expect(operations['OpaqueController.get']?.parameters).toEqual([
        { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
      ]);
    });

    it('leaves out the Accept, Content-Type and Authorization headers, which OpenAPI ignores', async () => {
      class Headers {
        @IsString()
        Accept: string;

        @IsString()
        'X-Kept': string;
      }
      @JsonController('/headers')
      class HeadersController {
        @Get('/')
        headers(
          @HeaderParam('authorization') authorization: string,
          @HeaderParam('Content-Type') contentType: string,
          @HeaderParams() headers: Headers,
        ) {
          return [authorization, contentType, headers];
        }
      }

      const operations = operationsById(await documentOf({ controllers: [HeadersController] }));

      expect(operations['HeadersController.headers']?.parameters).toEqual([
        { name: 'X-Kept', in: 'header', required: true, schema: { type: 'string' } },
      ]);
    });

    it('tells the parameters apart by their place and name, which for a header is the same in any letter case', async () => {
      @JsonController('/search')
      class SearchController {
        @Get('/')
        search(
          @QueryParam('accept') accept: string,
          @QueryParam('page') page: number,
          @QueryParam('Page') title: string,
          @HeaderParam('page') pageHeader: string,
          @HeaderParam('X-Trace') trace: string,
          @HeaderParam('x-trace') sameTrace: number,
        ) {
          return [accept, page, title, pageHeader, trace, sameTrace];
        }
      }

      const operations = operationsById(await documentOf({ controllers: [SearchController] }));

      expect(operations['SearchController.search']?.parameters).toEqual([
        { name: 'accept', in: 'query', required: false, schema: { type: 'string' } },
        { name: 'page', in: 'query', required: false, schema: { type: 'number' } },
        { name: 'Page', in: 'query', required: false, schema: { type: 'string' } },
        { name: 'page', in: 'header', required: false, schema: { type: 'string' } },
        { name: 'X-Trace', in: 'header', required: false, schema: { type: 'string' } },
      ]);
    });

    it('describes a parameter of the path from its own decorator, next to one of the query with the same name', async () => {
      @JsonController('/lists')
      class ListController {
        @Get('/:id')
        get(@QueryParam('id') itemIds: string, @Param('id') id: number) {
          return [itemIds, id];
        }
      }

      const operations = operationsById(await documentOf({ controllers: [ListController] }));

      expect(operations['ListController.get']?.parameters).toEqual([
        { name: 'id', in: 'path', required: true, schema: { type: 'number' } },
        { name: 'id', in: 'query', required: false, schema: { type: 'string' } },
      ]);
    });

    it('rejects a parameter with an empty name', () => {
      @JsonController('/empty')
      class EmptyController {
        @Get('/')
        empty(@QueryParam('') value: string) {
          return value;
        }
      }

      expect(() => routingControllersToSpec({ controllers: [EmptyController] })).toThrow(
        new TypeError(
          "@QueryParam('') of EmptyController.empty has an empty name, which OpenAPI cannot describe: give it the " +
            'name of the value it reads.',
        ),
      );
    });

    it('leaves out the parameters without a name, which JavaScript can declare and which read no value', async () => {
      // JavaScript can call the decorators without the name that their types require.
      const noName = undefined as unknown as string;
      @JsonController('/nameless')
      class NamelessController {
        @Get('/:id')
        find(@Param(noName) id?: string, @QueryParam(noName) query?: string, @HeaderParam('X-Kept') kept?: string) {
          return [id, query, kept];
        }

        @Post('/')
        create(
          @BodyParam(noName) part?: string,
          @UploadedFile(noName) file?: unknown,
          @BodyParam('kept') kept?: string,
        ) {
          return [part, file, kept];
        }
      }

      const operations = operationsById(await documentOf({ controllers: [NamelessController] }));

      expect(operations['NamelessController.find']?.parameters).toEqual([
        { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        { name: 'X-Kept', in: 'header', required: false, schema: { type: 'string' } },
      ]);
      expect(operations['NamelessController.create']?.requestBody).toEqual({
        content: {
          'application/json': { schema: { type: 'object', properties: { kept: { type: 'string' } } } },
        },
        required: false,
      });
    });
  });

  describe('request bodies', () => {
    it('describes a scalar body, and requires the body of a required upload', async () => {
      @JsonController('/bodies')
      class BodiesController {
        @Post('/text')
        text(@Body({ required: true }) text: string) {
          return text;
        }

        @Post('/upload')
        upload(@UploadedFile('file', { required: true }) file: unknown) {
          return file;
        }

        // A body of any kind says nothing: the parts alone describe the request.
        @Post('/upload-with-fields')
        uploadWithFields(@Body() fields: object, @UploadedFile('file', { required: true }) file: unknown) {
          return [fields, file];
        }
      }

      const operations = operationsById(await documentOf({ controllers: [BodiesController] }));
      expect(operations['BodiesController.uploadWithFields']?.requestBody).toEqual(
        operations['BodiesController.upload']?.requestBody,
      );

      expect(operations['BodiesController.text']?.requestBody).toEqual({
        content: { 'application/json': { schema: { type: 'string' } } },
        required: true,
      });
      expect(operations['BodiesController.upload']?.requestBody).toEqual({
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              properties: {
                file: { type: 'string', format: 'binary', contentMediaType: 'application/octet-stream' },
              },
              required: ['file'],
            },
            encoding: { file: { contentType: 'application/octet-stream' } },
          },
        },
        required: true,
      });
    });

    it('describes a raw body as one of any media type, unless the action parses the body', async () => {
      const Name = createParamDecorator({ body: true, value: (_action, body) => (body as { name?: unknown }).name });
      @JsonController('/raw')
      class RawController {
        @Post('/alone')
        alone(@RawBody() raw: Buffer) {
          return raw;
        }

        @Post('/required')
        required(@RawBody({ required: true }) raw: Buffer) {
          return raw;
        }

        @Post('/with-body')
        withBody(@RawBody() raw: Buffer, @Body() body: string) {
          return [raw, body];
        }

        @Post('/with-body-param')
        withBodyParam(@RawBody({ required: true }) raw: Buffer, @BodyParam('name') name: string) {
          return [raw, name];
        }

        @Post('/with-custom')
        withCustom(@RawBody() raw: Buffer, @Name name: string) {
          return [raw, name];
        }

        @Post('/described')
        @OpenAPI(operation => ({ ...operation, requestBody: { content: { 'application/x-protobuf': {} } } }))
        described(@RawBody() raw: Buffer) {
          return raw;
        }

        @Post('/added')
        @OpenAPI({ requestBody: { content: { 'application/x-protobuf': {} } } })
        added(@RawBody() raw: Buffer) {
          return raw;
        }
      }

      const operations = operationsById(await documentOf({ controllers: [RawController] }));

      expect(operations['RawController.alone']?.requestBody).toEqual({ content: { '*/*': {} }, required: false });
      expect(operations['RawController.required']?.requestBody).toEqual({ content: { '*/*': {} }, required: true });
      expect(operations['RawController.withBody']?.requestBody).toEqual({
        content: { 'application/json': { schema: { type: 'string' } } },
        required: false,
      });
      expect(operations['RawController.withBodyParam']?.requestBody).toEqual({
        content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' } } } } },
        // A request without a body gets a 400, for the raw one.
        required: true,
      });
      expect(operations['RawController.withCustom']).not.toHaveProperty('requestBody');
      expect(operations['RawController.described']?.requestBody).toEqual({ content: { 'application/x-protobuf': {} } });
      expect(operations['RawController.added']?.requestBody).toEqual({
        content: { '*/*': {}, 'application/x-protobuf': {} },
        required: false,
      });
    });

    it('leaves out the body that only a custom decorator reads, which @OpenAPI() describes', async () => {
      const Tag = createParamDecorator({ body: true, value: (_action, body) => (body as { tag?: unknown }).tag });
      const tagBody: RequestBodyObject = {
        content: { 'application/json': { schema: { type: 'object', properties: { tag: { type: 'string' } } } } },
      };
      @JsonController('/tags')
      class TagsController {
        @Post('/plain')
        plain(@Tag tag: string) {
          return tag;
        }

        @Post('/described')
        @OpenAPI({ requestBody: tagBody })
        described(@Tag tag: string) {
          return tag;
        }

        @Post('/both')
        both(@Tag tag: string, @Body() body: string) {
          return [tag, body];
        }
      }

      const operations = operationsById(await documentOf({ controllers: [TagsController] }));

      expect(operations['TagsController.plain']).not.toHaveProperty('requestBody');
      expect(operations['TagsController.described']?.requestBody).toEqual(tagBody);
      expect(operations['TagsController.both']?.requestBody).toEqual({
        content: { 'application/json': { schema: { type: 'string' } } },
        required: false,
      });
    });
  });

  describe('responses', () => {
    it('describes each response by the reason phrase of its status, and gives 204 and 304 no content', async () => {
      @JsonController('/statuses')
      @ResponseSchema('Problem', { statusCode: 'default' })
      class StatusesController {
        @Post('/')
        @HttpCode(201)
        @ResponseSchema('Problem', { statusCode: '4XX' })
        @ResponseSchema('Problem', { statusCode: 299 })
        created() {
          return;
        }

        @Get('/not-modified')
        @HttpCode(304)
        notModified() {
          return;
        }
      }

      const document = await documentOf(
        { controllers: [StatusesController] },
        { document: { components: { schemas: { Problem: { type: 'object' } } } } },
      );
      const operations = operationsById(document);
      const problem = { 'application/json': { schema: { $ref: '#/components/schemas/Problem' } } };

      // The responses of the controller come first.
      expect(operations['StatusesController.created']?.responses).toEqual({
        default: { description: 'Default response', content: problem },
        '4XX': { description: 'Status 4XX', content: problem },
        '299': { description: 'Status 299', content: problem },
        '201': { description: 'Created', content: { 'application/json': {} } },
      });
      expect(operations['StatusesController.notModified']?.responses).toEqual({
        default: { description: 'Default response', content: problem },
        '304': { description: 'Not Modified' },
      });
    });
  });

  describe('security', () => {
    it('gives the actions with @Authorized() the security of the authorized option', async () => {
      @JsonController('/secured')
      class SecuredController {
        @Get('/open')
        open() {
          return;
        }

        @Get('/closed')
        @Authorized()
        closed() {
          return;
        }
      }
      @Authorized()
      @Controller('/all-secured')
      class AllSecuredController {
        @Get('/')
        list() {
          return;
        }
      }
      const authorized = [{ bearerAuth: [] }];

      const operations = operationsById(
        await documentOf(
          { controllers: [SecuredController, AllSecuredController] },
          { ...SECURITY_SCHEMES, authorized },
        ),
      );

      expect(operations['SecuredController.open']?.security).toBeUndefined();
      expect(operations['SecuredController.closed']?.security).toEqual([{ bearerAuth: [] }]);
      expect(operations['AllSecuredController.list']?.security).toEqual([{ bearerAuth: [] }]);
      // Each operation has its own copy.
      expect(operations['SecuredController.closed']?.security).not.toBe(authorized);
      expect(operations['SecuredController.closed']?.security?.[0]).not.toBe(authorized[0]);
      // Without the option, the document says nothing of it.
      const unsaid = operationsById(await documentOf({ controllers: [SecuredController] }));
      expect(unsaid['SecuredController.closed']?.security).toBeUndefined();
    });

    it('calls an authorized function with the roles of the controller and the action, and its route', async () => {
      @Authorized('admin')
      @JsonController('/admin')
      class AdminController {
        @Get('/')
        @Authorized(['editor'])
        list() {
          return;
        }
      }
      const calls: [readonly string[], OpenApiRoute][] = [];

      const operations = operationsById(
        await documentOf(
          { controllers: [AdminController] },
          {
            ...SECURITY_SCHEMES,
            authorized: (roles, route) => {
              calls.push([roles, route]);
              return [{ bearerAuth: [...roles] }];
            },
          },
        ),
      );

      expect(operations['AdminController.list']?.security).toEqual([{ bearerAuth: ['admin', 'editor'] }]);
      expect(calls).toEqual([[['admin', 'editor'], expect.objectContaining({ path: '/admin/', method: 'get' })]]);
    });

    it('rejects an authorized function that returns no array', () => {
      @JsonController('/admin')
      class AdminController {
        @Get('/')
        @Authorized()
        list() {
          return;
        }
      }

      expect(() =>
        routingControllersToSpec(
          { controllers: [AdminController] },
          { authorized: () => ({ bearerAuth: [] }) as unknown as [] },
        ),
      ).toThrow(
        new TypeError(
          'The authorized option returned an object for AdminController.list: return an array of security ' +
            'requirements, such as [{ bearerAuth: [] }].',
        ),
      );
    });
  });

  describe('patches', () => {
    it('applies the operation option to every operation, before the decorators of the controller and the action', async () => {
      @JsonController('/patched')
      @OpenAPI(operation => ({ ...operation, description: `${operation.description ?? ''} > controller` }))
      class PatchedController {
        @Get('/')
        @OpenAPI(operation => ({ ...operation, description: `${operation.description ?? ''} > action` }))
        get() {
          return;
        }

        @Post('/')
        post() {
          return;
        }
      }
      const routes: string[] = [];

      const operations = operationsById(
        await documentOf(
          { controllers: [PatchedController] },
          {
            operation: (operation, route) => {
              routes.push(`${route.method} ${route.path}`);
              return {
                ...operation,
                description: 'option',
                responses: { ...operation.responses, '500': { description: 'Internal Server Error' } },
              };
            },
          },
        ),
      );

      expect(routes).toEqual(['get /patched/', 'post /patched/']);
      expect(operations['PatchedController.get']?.description).toBe('option > controller > action');
      expect(operations['PatchedController.post']?.description).toBe('option > controller');
      expect(operations['PatchedController.post']?.responses?.['500']).toEqual({
        description: 'Internal Server Error',
      });
    });

    it('merges an operation object option into every operation', async () => {
      @JsonController('/merged')
      class MergedController {
        @Get('/')
        get() {
          return;
        }
      }

      const operations = operationsById(
        await documentOf(
          { controllers: [MergedController] },
          { operation: { responses: { '500': { description: 'Internal Server Error' } } } },
        ),
      );

      expect(operations['MergedController.get']?.responses).toEqual({
        '200': { description: 'OK', content: { 'application/json': {} } },
        '500': { description: 'Internal Server Error' },
        ...JSON_ERROR_RESPONSES,
      });
    });

    it('rejects a patch function that returns no operation', () => {
      @JsonController('/broken')
      class BrokenController {
        @Get('/')
        // The types refuse a function that returns no operation, and the test gives one on purpose, as JavaScript can.
        @OpenAPI((() => undefined) as never)
        get() {
          return;
        }
      }

      expect(() => routingControllersToSpec({ controllers: [BrokenController] })).toThrow(
        new TypeError(
          'A function given to @OpenAPI() or to the operation option returned undefined for BrokenController.get: it ' +
            'must return the operation.',
        ),
      );
    });
  });
});
