import { IsString } from '@kken94/class-validator';
import {
  Body,
  Get,
  getMetadataArgsStorage,
  HeaderParam,
  JsonController,
  Param,
  Post,
  Put,
  QueryParam,
} from '../../src';
import { OpenAPI, routingControllersToSpec } from '../../src/openapi';
import { mergeValue } from '../../src/openapi/utils/merge.util';
import { defined } from '../utilities/defined';
import { documentOf, JSON_ERROR_RESPONSES, operationsById } from '../utilities/openapi';

class Filter {
  @IsString()
  text: string;
}

describe('the merge rules of @OpenAPI(), the operation option and the document option', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  it('merges objects key by key and replaces arrays', async () => {
    @JsonController('/items')
    class ItemsController {
      @Get('/')
      @OpenAPI({ tags: ['Extra'], responses: { '200': { description: 'Fine' } } })
      list() {
        return;
      }
    }

    const operation = operationsById(await documentOf({ controllers: [ItemsController] }))['ItemsController.list'];

    expect(operation?.tags).toEqual(['Extra']);
    expect(operation?.responses).toEqual({
      '200': { description: 'Fine', content: { 'application/json': {} } },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('merges parameters by location and name, and adds the others after them', async () => {
    @JsonController('/items')
    class ItemsController {
      @Get('/')
      @OpenAPI({
        parameters: [
          { name: 'X-New', in: 'header', schema: { type: 'string' } },
          { $ref: '#/components/parameters/Page' },
          { $ref: '#/components/parameters/Size' },
          { name: 'limit', in: 'header', description: 'Another location', schema: { type: 'string' } },
          { name: 'limit', in: 'query', description: 'At most 100' },
        ],
      })
      list(@QueryParam('limit') limit: number) {
        return limit;
      }
    }
    const parameter = { in: 'query' as const, schema: { type: 'integer' as const } };

    const operation = operationsById(
      await documentOf(
        { controllers: [ItemsController] },
        {
          document: {
            components: { parameters: { Page: { name: 'page', ...parameter }, Size: { name: 'size', ...parameter } } },
          },
        },
      ),
    )['ItemsController.list'];

    expect(operation?.parameters).toEqual([
      { name: 'limit', in: 'query', required: false, schema: { type: 'number' }, description: 'At most 100' },
      { name: 'X-New', in: 'header', schema: { type: 'string' } },
      { $ref: '#/components/parameters/Page' },
      { $ref: '#/components/parameters/Size' },
      { name: 'limit', in: 'header', description: 'Another location', schema: { type: 'string' } },
    ]);
  });

  it('replaces a schema, and swaps the schema and the content of a parameter', async () => {
    @JsonController('/items')
    class ItemsController {
      @Post('/')
      @OpenAPI({
        parameters: [
          { name: 'filter', in: 'query', schema: { type: 'string' } },
          { name: 'X-Count', in: 'header', content: { 'application/json': { schema: { type: 'integer' } } } },
        ],
        requestBody: { content: { 'application/json': { schema: { type: 'array', items: { type: 'string' } } } } },
      })
      create(@QueryParam('filter') filter: Filter, @HeaderParam('X-Count') count: number, @Body() body: Filter) {
        return [filter, count, body];
      }
    }

    const operation = operationsById(await documentOf({ controllers: [ItemsController] }))['ItemsController.create'];

    // Merged key by key, the schemas would hold both a $ref and the type of the patch.
    expect(operation?.parameters).toEqual([
      { name: 'filter', in: 'query', required: false, schema: { type: 'string' } },
      {
        name: 'X-Count',
        in: 'header',
        required: false,
        content: { 'application/json': { schema: { type: 'integer' } } },
      },
    ]);
    expect(operation?.requestBody).toEqual({
      content: { 'application/json': { schema: { type: 'array', items: { type: 'string' } } } },
      required: false,
    });
  });

  it('never writes a key of a patch into a prototype', () => {
    const patch: unknown = JSON.parse('{"__proto__": {"polluted": true}, "info": {"__proto__": {"polluted": true}}}');

    const merged = mergeValue({ info: { title: 'Title' } }, patch) as Record<string, unknown>;

    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(merged.info)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.hasOwn(merged, '__proto__')).toBe(true);
  });

  it('merges the document option over the generated document, and writes the fields in the order of the specification', async () => {
    @JsonController('/items')
    class ItemsController {
      @Get('/')
      list() {
        return;
      }
    }

    const document = await documentOf(
      { controllers: [ItemsController] },
      {
        document: {
          'x-api-id': 'items',
          externalDocs: { url: 'https://example.com/docs' },
          security: [{ bearerAuth: [] }],
          tags: [{ name: 'Admin' }, { name: 'Items', description: 'The items' }],
          components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } } },
          webhooks: { itemSold: { post: { responses: { '204': { description: 'Received' } } } } },
          paths: { '/health': { get: { responses: { '200': { description: 'OK' } } } } },
          servers: [{ url: 'https://api.example.com' }],
          jsonSchemaDialect: 'https://json-schema.org/draft/2020-12/schema',
          info: { title: 'Items', 'x-owner': 'team' },
          openapi: '3.1.0',
        },
      },
    );

    expect(Object.keys(document)).toEqual([
      'openapi',
      'info',
      'jsonSchemaDialect',
      'servers',
      'paths',
      'webhooks',
      'components',
      'security',
      'tags',
      'externalDocs',
      'x-api-id',
    ]);
    expect(document.openapi).toBe('3.1.0');
    expect(document.info).toEqual({ title: 'Items', version: '1.0.0', 'x-owner': 'team' });
    expect(Object.keys(document.paths ?? {})).toEqual(['/items/', '/health']);
    // The given tags first, then those of the operations that they lack.
    expect(document.tags).toEqual([{ name: 'Admin' }, { name: 'Items', description: 'The items' }]);
  });

  it('writes the fields of a path in the order of the specification, the others after them', () => {
    const responses = { '200': { description: 'OK' } };
    const item = {
      'x-owner': 'team',
      parameters: [],
      servers: [],
      trace: { responses },
      get: { responses },
      description: 'All of it.',
      summary: 'Health',
      $ref: '#/paths/~1status',
    };

    const document = routingControllersToSpec({}, { document: { paths: { '/health': item, '/status': {} } } });

    expect(Object.keys(document.paths?.['/health'] ?? {})).toEqual([
      '$ref',
      'summary',
      'description',
      'get',
      'trace',
      'servers',
      'parameters',
      'x-owner',
    ]);
  });

  it('takes for operations only the methods of the paths that the document option gives', () => {
    const health = {
      get: { operationId: 'health', tags: ['Health'] },
      // As JavaScript can give it.
      post: null as never,
      'x-probe': { operationId: 'health', tags: ['Probe'] },
    };

    const document = routingControllersToSpec({}, { document: { paths: { '/health': health } } });

    // An extension is no operation: it gives no tag, and may repeat an operationId.
    expect(document.tags).toEqual([{ name: 'Health' }]);
  });

  it('adds the tags of the operations to the document in the order of their first use', async () => {
    @JsonController('/items')
    class ItemsController {
      @Get('/')
      @OpenAPI({ tags: ['Items', 'Shared'] })
      list() {
        return;
      }
    }
    @JsonController('/users')
    class UsersController {
      @Get('/')
      @OpenAPI({ tags: ['Shared', 'Users'] })
      list() {
        return;
      }
    }

    const document = await documentOf(
      { controllers: [ItemsController, UsersController] },
      { document: { tags: [{ name: 'Users', description: 'People' }] } },
    );

    expect(document.tags).toEqual([{ name: 'Users', description: 'People' }, { name: 'Items' }, { name: 'Shared' }]);
    // Without operations nor given tags, the document has none.
    expect(routingControllersToSpec({ controllers: [] }).tags).toBeUndefined();
  });

  it('writes a default title and version, and the fields of an operation in the order of the specification', async () => {
    @JsonController('/items')
    class ItemsController {
      @Put('/:id')
      @OpenAPI({
        'x-rate-limit': 10,
        servers: [{ url: 'https://eu.example.com' }],
        security: [],
        deprecated: true,
        callbacks: {},
        externalDocs: { url: 'https://example.com/items' },
        description: 'Changes an item',
      })
      update(@Param('id') id: string, @Body() item: object): unknown {
        return { ...item, id };
      }
    }

    const document = await documentOf({ controllers: [ItemsController] });

    expect(document.info).toEqual({ title: '', version: '1.0.0' });
    expect(Object.keys(defined(operationsById(document)['ItemsController.update'], 'The operation'))).toEqual([
      'tags',
      'summary',
      'description',
      'externalDocs',
      'operationId',
      'parameters',
      'requestBody',
      'responses',
      'callbacks',
      'deprecated',
      'security',
      'servers',
      'x-rate-limit',
    ]);
  });
});
