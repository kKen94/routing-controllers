import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Controller, Get, JsonController } from '../../src';
import { routingControllersToSpec, type OpenApiDocument, type OpenApiRoute } from '../../src/openapi';
import { pathTemplates } from '../../src/openapi/utils/path-templates.util';
import { defined } from '../utilities/defined';
import { documentOf, operationsById } from '../utilities/openapi';
import { RootController, UserPostsController, UsersController } from './fixtures/controllers';

const expected: unknown = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'spec.json'), 'utf8'));

// The tests of routing-controllers-openapi 5.0.1's index.test.ts, on the API and the OpenAPI 3.1 output of the port.

const routing = { controllers: [UsersController, UserPostsController, RootController], routePrefix: '/api' };

describe('index', () => {
  let document: OpenApiDocument;

  beforeAll(async () => {
    document = await documentOf(routing, {
      document: {
        components: {
          securitySchemes: {
            basicAuth: { scheme: 'basic', type: 'http' },
            bearerAuth: { scheme: 'bearer', type: 'http' },
          },
        },
        info: { title: 'My app', version: '1.2.0' },
      },
    });
  });

  it('generates an OpenAPI spec from routing-controllers metadata', () => {
    expect(document).toEqual(expected);
    // The fields come in the order of the specification.
    expect(JSON.stringify(document)).toEqual(JSON.stringify(expected));
  });

  it('parses actions in declared order from controller metadata', () => {
    const routes: OpenApiRoute[] = [];
    routingControllersToSpec(routing, {
      operationId: route => {
        routes.push(route);
        return `${route.action.target.name}.${route.action.method}`;
      },
    });

    expect(routes.map(route => [route.action.target, route.action.method, route.method, route.path])).toEqual([
      [UsersController, 'listUsers', 'get', '/api/users/'],
      [UsersController, 'listUsersInRange', 'get', '/api/users/{from}-{to}'],
      [UsersController, 'getUser', 'get', '/api/users/{userId}'],
      [UsersController, 'createUser', 'post', '/api/users/'],
      [UsersController, 'createUserWithType', 'post', '/api/users/withType'],
      [UsersController, 'createManyUsers', 'put', '/api/users/many'],
      [UsersController, 'createNestedUsers', 'post', '/api/users/nested'],
      [UsersController, 'createUserPost', 'post', '/api/users/{userId}/posts'],
      [UsersController, 'deleteUsersByVersion', 'delete', '/api/users/versions/{version}'],
      [UsersController, 'putUserDefault', 'put', '/api/users'],
      [UsersController, 'putUserAvatar', 'put', '/api/users/{userId}/avatar'],
      [UserPostsController, 'getUserPost', 'get', '/api/users/{userId}/posts/{postId}'],
      [UserPostsController, 'patchUserPost', 'patch', '/api/users/{userId}/posts/{postId}'],
      [UserPostsController, 'createUserPostImages', 'post', '/api/users/{userId}/posts/{postId}/images'],
      [RootController, 'getDefaultPath', 'get', '/api'],
      [RootController, 'getStringPath', 'get', '/api/stringPath'],
    ]);
  });

  it('gets full OpenAPI-formatted paths', async () => {
    @JsonController('/users')
    class FullPathController {
      @Get('/')
      listUsers() {
        return;
      }
    }
    @Controller()
    class NoRouteController {
      @Get()
      root() {
        return;
      }

      @Get('/all')
      all() {
        return;
      }
    }

    const paths = async (routePrefix?: string) =>
      Object.keys(
        defined(
          (await documentOf({ controllers: [FullPathController, NoRouteController], routePrefix })).paths,
          'The paths',
        ),
      );

    expect(await paths('/api')).toEqual(['/api/users/', '/api', '/api/all']);
    expect(await paths(undefined)).toEqual(['/users/', '/', '/all']);
  });

  it('converts Express paths into OpenAPI paths', () => {
    const paths = (route: string) => pathTemplates(route).map(template => template.path);

    expect(paths('')).toEqual(['']);
    expect(paths('/')).toEqual(['/']);
    expect(paths('123')).toEqual(['123']);
    expect(paths('/users')).toEqual(['/users']);
    expect(paths('/users/:userId')).toEqual(['/users/{userId}']);
    expect(paths('/users/:userId/:from-:to')).toEqual(['/users/{userId}/{from}-{to}']);
    // path-to-regexp 8, which Express 5 and @koa/router read, writes an optional part as a group.
    expect(paths('/users/:userId{/:limit}')).toEqual(['/users/{userId}', '/users/{userId}/{limit}']);
    // Of two sibling groups, a request of one segment binds the first: /a/{c} alone matches no request.
    expect(paths('/a{/:b}{/:c}')).toEqual(['/a', '/a/{b}', '/a/{b}/{c}']);
    expect(paths('/a{/:b}{/*c}')).toEqual(['/a', '/a/{b}', '/a/{b}/{c}']);
    expect(paths('/a{/:b}{/:c}{/:d}')).toEqual(['/a', '/a/{b}', '/a/{b}/{c}', '/a/{b}/{c}/{d}']);
    expect(paths('/a{}')).toEqual(['/a']);
    // It has no inline patterns: the routers reject them, and so does the generator.
    expect(() => paths('/users/:userId(\\d+)')).toThrow(TypeError);
    expect(() => paths('/users/:type(user|admin)')).toThrow(TypeError);
    // Nor can it tell where one parameter ends and the next one starts.
    expect(() => paths('/users/:first:last')).toThrow(TypeError);
  });

  it('gets OpenAPI Operation IDs', async () => {
    @JsonController('/another')
    class AnotherController {
      @Get('/')
      anotherMethod() {
        return;
      }
    }

    expect(operationsById(document)['UsersController.listUsers']).toBeDefined();
    const another = await documentOf({ controllers: [AnotherController] });
    expect(Object.keys(operationsById(another))).toEqual(['AnotherController.anotherMethod']);
  });
});

describe('getRequestBody', () => {
  let operations: ReturnType<typeof operationsById>;

  beforeAll(async () => {
    operations = operationsById(await documentOf(routing));
  });

  it('parse a single `body` metadata item into a single `object` schema', () => {
    expect(operations['UsersController.createUser']?.requestBody).toEqual({
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/CreateUserBody' },
        },
      },
      required: false,
    });
  });

  it('parse a single `body` metadata item of array type into a single `object` schema', () => {
    expect(operations['UsersController.createManyUsers']?.requestBody).toEqual({
      content: {
        'application/json': {
          schema: { items: { $ref: '#/components/schemas/CreateUserBody' }, type: 'array' },
        },
      },
      required: true,
    });
  });

  it('parse a single `body-param` metadata item into a single `object` schema', () => {
    expect(operations['UserPostsController.patchUserPost']?.requestBody).toEqual({
      content: {
        'application/json': {
          schema: { properties: { token: { type: 'string' } }, type: 'object' },
        },
      },
      required: false,
    });
  });

  it('combine multiple `body-param` metadata items into a single `object` schema', () => {
    expect(operations['UsersController.putUserDefault']?.requestBody).toEqual({
      content: {
        'application/json': {
          schema: {
            properties: {
              limit: { type: 'number' },
              query: { $ref: '#/components/schemas/UserQuery' },
              token: { type: 'string' },
            },
            required: ['token'],
            type: 'object',
          },
        },
      },
      // A required part needs a body.
      required: true,
    });
  });

  it('wrap `body` and `body-param` metadata items under a single `allOf` schema', () => {
    expect(operations['UsersController.createUserPost']?.requestBody).toEqual({
      content: {
        'application/json': {
          schema: {
            allOf: [
              { $ref: '#/components/schemas/CreatePostBody' },
              { properties: { token: { type: 'string' } }, type: 'object' },
            ],
          },
        },
      },
      required: true,
    });
  });

  it('parse a single `UploadedFile` metadata into a single `object` schema under content-type `multipart/form-data`', () => {
    expect(operations['UsersController.putUserAvatar']?.requestBody).toEqual({
      content: {
        'multipart/form-data': {
          schema: {
            properties: {
              image: { format: 'binary', type: 'string', contentMediaType: 'application/octet-stream' },
            },
            type: 'object',
          },
          encoding: { image: { contentType: 'application/octet-stream' } },
        },
      },
      required: false,
    });
  });

  it('wrap `body` and others metadata containing `UploadedFiles` items under a single `allOf` schema under content-type `multipart/form-data`', () => {
    expect(operations['UserPostsController.createUserPostImages']?.requestBody).toEqual({
      content: {
        'multipart/form-data': {
          schema: {
            allOf: [
              { $ref: '#/components/schemas/CreateUserPostImagesBody' },
              {
                properties: {
                  images: {
                    items: { format: 'binary', type: 'string', contentMediaType: 'application/octet-stream' },
                    type: 'array',
                  },
                  token: { type: 'string' },
                },
                type: 'object',
              },
            ],
          },
          encoding: { images: { contentType: 'application/octet-stream' } },
        },
      },
      required: true,
    });
  });
});
