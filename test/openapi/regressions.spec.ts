import {
  All,
  Body,
  Get,
  getMetadataArgsStorage,
  HeaderParam,
  JsonController,
  Method,
  Param,
  QueryParam,
  QueryParams,
} from '../../src';
import { OpenAPI, ResponseSchema, routingControllersToSpec, type SkippedAction } from '../../src/openapi';
import { defined } from '../utilities/defined';
import { documentOf, JSON_ERROR_RESPONSES, operationsById, thrownBy } from '../utilities/openapi';

// The defects of routing-controllers-openapi 5.0.1, R1 to R14, each with the behavior of the port.

describe('regressions of routing-controllers-openapi 5.0.1', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  it('R1: an optional path parameter is a path of its own, where it is required', async () => {
    @JsonController('/users')
    class UsersController {
      @Get('{/:id}')
      get(@Param('id') id: string) {
        return id;
      }
    }

    const document = await documentOf({ controllers: [UsersController] });

    expect(document.paths?.['/users']?.get?.parameters).toBeUndefined();
    expect(document.paths?.['/users/{id}']?.get?.parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    ]);
    expect(Object.keys(operationsById(document))).toEqual(['UsersController.get', 'UsersController.get_1']);
  });

  it('R1: the optional parameter of path-to-regexp 6 is an error that shows the syntax of version 8', () => {
    @JsonController('/users')
    class UsersController {
      @Get('/:id?')
      get(@Param('id') id: string) {
        return id;
      }
    }

    const error = thrownBy(() => routingControllersToSpec({ controllers: [UsersController] }));

    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toBe(
      "The route '/users/:id?' of UsersController.get is not in the syntax of path-to-regexp 8, which Express 5 " +
        "and @koa/router read: write an optional part as '{/:id}', a wildcard as '/*path', and a pattern, such as " +
        "'/:id(\\d+)', as a regular expression route.",
    );
    // The error of path-to-regexp says where the route went wrong.
    expect(error.cause).toMatchObject({ message: expect.stringContaining('Unexpected ? at index 10') });
  });

  it('R2: @QueryParams() of an object type describes no parameter instead of crashing', async () => {
    @JsonController('/q')
    class QController {
      @Get('/')
      list(@QueryParams() query: object) {
        return query;
      }
    }

    const operations = operationsById(await documentOf({ controllers: [QController] }));

    expect(operations['QController.list']?.parameters).toBeUndefined();
  });

  it('R3: an action inherited from an abstract base controller is documented with its parameters', async () => {
    abstract class BaseController {
      @Get('/:id')
      getOne(@Param('id') id: number) {
        return id;
      }
    }
    @JsonController('/items')
    class ItemsController extends BaseController {}

    const document = await documentOf({ controllers: [ItemsController] });

    expect(document.paths?.['/items/{id}']?.get).toMatchObject({
      tags: ['Items'],
      operationId: 'ItemsController.getOne',
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'number' } }],
    });
  });

  it('R4: only the listed controllers are documented', async () => {
    @JsonController('/a')
    class AController {
      @Get('/')
      a() {
        return;
      }
    }
    @JsonController('/b')
    class BController {
      @Get('/')
      b() {
        return;
      }
    }

    expect(Object.keys((await documentOf({ controllers: [AController] })).paths ?? {})).toEqual(['/a/']);
    expect(Object.keys((await documentOf({ controllers: [BController] })).paths ?? {})).toEqual(['/b/']);
  });

  it('R5: @ResponseSchema(String) is described inline', async () => {
    @JsonController('/s')
    class SController {
      @Get('/')
      @ResponseSchema(String)
      s() {
        return;
      }
    }

    const operations = operationsById(await documentOf({ controllers: [SController] }));

    expect(operations['SController.s']?.responses).toEqual({
      '200': { description: 'OK', content: { 'application/json': { schema: { type: 'string' } } } },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('R6: @ResponseSchema with a content type that the status lacks adds it', async () => {
    @JsonController('/f')
    class FController {
      @Get('/')
      @ResponseSchema('Blob', { contentType: 'application/octet-stream' })
      f() {
        return;
      }
    }

    const document = await documentOf(
      { controllers: [FController] },
      {
        document: {
          components: { schemas: { Blob: { type: 'string', contentMediaType: 'application/octet-stream' } } },
        },
      },
    );

    expect(operationsById(document)['FController.f']?.responses).toEqual({
      '200': {
        description: 'OK',
        content: { 'application/octet-stream': { schema: { $ref: '#/components/schemas/Blob' } } },
      },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('R7: an @OpenAPI parameter merges into the parameter of its name and location', async () => {
    @JsonController('/m')
    class MController {
      @Get('/')
      @OpenAPI({ parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } }] })
      m(@HeaderParam('X-Trace') trace: string, @QueryParam('page') page: number) {
        return [trace, page];
      }
    }

    const operations = operationsById(await documentOf({ controllers: [MController] }));

    expect(operations['MController.m']?.parameters).toEqual([
      { name: 'X-Trace', in: 'header', required: false, schema: { type: 'string' } },
      { name: 'page', in: 'query', required: false, schema: { type: 'integer', minimum: 1 } },
    ]);
  });

  it('R8: a routePrefix without a leading slash gives paths that start with one', async () => {
    @JsonController('/p')
    class PController {
      @Get('/x')
      x() {
        return;
      }
    }

    const document = await documentOf({ controllers: [PController], routePrefix: 'api' });

    expect(Object.keys(document.paths ?? {})).toEqual(['/api/p/x']);
  });

  it('R9: @All() and methods that OpenAPI does not have are skipped and reported', async () => {
    @JsonController('/w')
    class WController {
      @All('/all')
      all() {
        return;
      }

      @Method('copy', '/copy')
      copy() {
        return;
      }
    }
    const skipped: SkippedAction[] = [];

    const document = await documentOf({ controllers: [WController] }, { onSkip: action => skipped.push(action) });

    expect(document.paths).toEqual({});
    expect(skipped).toEqual([
      {
        controller: WController,
        method: 'all',
        reason: '@All() answers every HTTP method, and an OpenAPI operation describes one',
      },
      { controller: WController, method: 'copy', reason: 'the HTTP method COPY has no operation in OpenAPI 3.1' },
    ]);
  });

  it('R10: parameters without design:paramtypes are described from the types of their decorators', async () => {
    // Decorators applied by hand, as tsx and esbuild compile them: TypeScript writes no design:paramtypes.
    class NoMetadataController {
      list(page: unknown, limit: unknown) {
        return [page, limit];
      }
    }
    JsonController('/n')(NoMetadataController);
    const descriptor = defined(
      Object.getOwnPropertyDescriptor(NoMetadataController.prototype, 'list'),
      'The descriptor',
    );
    Get('/')(NoMetadataController.prototype, 'list', descriptor);
    QueryParam('page', { type: String })(NoMetadataController.prototype, 'list', 0);
    QueryParam('limit', { type: Number })(NoMetadataController.prototype, 'list', 1);

    const operations = operationsById(await documentOf({ controllers: [NoMetadataController] }));

    expect(operations['NoMetadataController.list']?.parameters).toEqual([
      { name: 'page', in: 'query', required: false, schema: { type: 'string' } },
      { name: 'limit', in: 'query', required: false, schema: { type: 'number' } },
    ]);
  });

  it('R11: isArray and type: Number describe arrays and numbers inline', async () => {
    @JsonController('/ids')
    class IdsController {
      @Get('/')
      ids(
        @QueryParam('tags', { isArray: true }) tags: string,
        @QueryParam('ids', { isArray: true, type: Number }) ids: number[],
        @QueryParam('limit', { type: Number }) limit: number,
      ) {
        return [tags, ids, limit];
      }
    }

    const operations = operationsById(await documentOf({ controllers: [IdsController] }));

    expect(operations['IdsController.ids']?.parameters).toEqual([
      { name: 'tags', in: 'query', required: false, schema: { type: 'array', items: { type: 'string' } } },
      { name: 'ids', in: 'query', required: false, schema: { type: 'array', items: { type: 'number' } } },
      { name: 'limit', in: 'query', required: false, schema: { type: 'number' } },
    ]);
  });

  it('R12: two @ResponseSchema of one status and two content types give one response with both', async () => {
    @JsonController('/c')
    class CController {
      @Get('/')
      @ResponseSchema('A')
      @ResponseSchema('B', { contentType: 'text/csv' })
      c() {
        return;
      }
    }

    const document = await documentOf(
      { controllers: [CController] },
      { document: { components: { schemas: { A: {}, B: {} } } } },
    );

    expect(operationsById(document)['CController.c']?.responses).toEqual({
      '200': {
        description: 'OK',
        content: {
          'application/json': { schema: { $ref: '#/components/schemas/A' } },
          'text/csv': { schema: { $ref: '#/components/schemas/B' } },
        },
      },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('R13: @Body() of an interface is any JSON, with no description', async () => {
    interface Payload {
      a: string;
    }
    @JsonController('/b')
    class BodyController {
      @Get('/')
      b(@Body() payload: Payload) {
        return payload;
      }
    }

    const operations = operationsById(await documentOf({ controllers: [BodyController] }));

    expect(operations['BodyController.b']?.requestBody).toEqual({
      content: { 'application/json': { schema: {} } },
      required: false,
    });
  });

  it('R14: two actions on one path template with other parameter names are an error', () => {
    @JsonController('/t')
    class TController {
      @Get('/:id')
      one(@Param('id') id: string) {
        return id;
      }

      @Get('/:userId')
      two(@Param('userId') userId: string) {
        return userId;
      }
    }

    expect(() => routingControllersToSpec({ controllers: [TController] })).toThrow(
      new TypeError(
        'TController.one (GET /t/{id}) and TController.two (GET /t/{userId}) answer the same requests, and the ' +
          'document can describe only one of them: change or remove one of the routes.',
      ),
    );
  });

  it('R14: paths that differ only in the names of their parameters are an error for other methods too', () => {
    @JsonController('/t')
    class TController {
      @Get('/:id')
      one(@Param('id') id: string) {
        return id;
      }

      @Method('delete', '/:userId')
      two(@Param('userId') userId: string) {
        return userId;
      }
    }

    expect(() => routingControllersToSpec({ controllers: [TController] })).toThrow(
      new TypeError(
        'The paths /t/{id} (TController.one) and /t/{userId} (TController.two) differ only in the names of their ' +
          'parameters, which OpenAPI does not allow: give the parameters the same names.',
      ),
    );
  });
});
