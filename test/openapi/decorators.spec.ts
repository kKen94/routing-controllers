import { ContentType, Controller, Get, getMetadataArgsStorage, HttpCode, JsonController, Param } from '../../src';
import { OpenAPI, ResponseSchema, type OperationObject } from '../../src/openapi';
import { defined } from '../utilities/defined';
import {
  documentOf,
  JSON_ERROR_RESPONSES,
  operationsById,
  responseOf,
  TEXT_ERROR_RESPONSES,
} from '../utilities/openapi';
import { ModelDto } from './fixtures/models';

// The tests of routing-controllers-openapi 5.0.1's decorators.test.ts, on the API and the OpenAPI 3.1 output of the
// port. A response without a description now has the reason phrase of its status, and a schema named by a string must
// exist: the document option gives the schemas of these names.

const NAMED_SCHEMAS = [
  'MyModelName',
  'MySuccessObject',
  'BadRequestErrorObject',
  'NotFoundErrorObject',
  'SuccessObject1',
  'SuccessObject2',
  'SuccessObject3',
  'SuccessObjects1',
  'CreatedObject2',
  'CreatedObjects3',
  'BadRequestObject4',
];

describe('decorators', () => {
  let operations: Record<string, OperationObject>;
  const operation = (method: string): OperationObject =>
    defined(operations[`UsersController.${method}`], `The operation ${method}`);

  beforeEach(async () => {
    getMetadataArgsStorage().reset();

    @JsonController('/users')
    class UsersController {
      @Get('/')
      @OpenAPI({
        description: 'List all users',
      })
      listUsers() {
        return;
      }

      @Get('/:userId')
      @OpenAPI(source => ({
        ...source,
        tags: [...(source.tags ?? []), 'custom-tag'],
      }))
      getUser(@Param('userId') userId: number) {
        return userId;
      }

      @Get('/multipleOpenAPIsWithObjectParam')
      @OpenAPI({
        summary: 'Some summary',
        ['x-custom-key']: 'This will be overwritten',
      })
      @OpenAPI({
        description: 'Some description',
        ['x-custom-key']: 'Custom value',
      })
      multipleOpenAPIsWithObjectParam() {
        return;
      }

      @Get('/multipleOpenAPIsWithFunctionParam')
      @OpenAPI(source => ({
        ...source,
        summary: 'Some summary',
        'x-custom-key': 10,
      }))
      @OpenAPI(source => ({
        ...source,
        description: 'Some description',
        'x-custom-key': (source['x-custom-key'] as number) * 2,
      }))
      multipleOpenAPIsWithFunctionParam() {
        return;
      }

      @Get('/multipleOpenAPIsWithMixedParam')
      @OpenAPI({
        summary: 'Some summary',
        'x-custom-key': 10,
      })
      @OpenAPI(source => ({
        ...source,
        description: 'Some description',
        'x-custom-key': (source['x-custom-key'] as number) * 2,
      }))
      multipleOpenAPIsWithMixedParam() {
        return;
      }

      @Get('/responseSchemaDefaults')
      @ResponseSchema(ModelDto)
      responseSchemaDefaults() {
        return;
      }

      @Get('/responseSchemaOptions')
      @ResponseSchema(ModelDto, {
        contentType: 'text/csv',
        description: 'Bad request',
        statusCode: 400,
      })
      responseSchemaOptions() {
        return;
      }

      @Get('/responseSchemaDecorators')
      @HttpCode(201)
      @ContentType('application/pdf')
      @ResponseSchema(ModelDto)
      responseSchemaDecorators() {
        return;
      }

      @Get('/responseSchemaArray')
      @ResponseSchema(ModelDto, { isArray: true })
      responseSchemaArray() {
        return;
      }

      @Get('/responseSchemaDecoratorAndOptions')
      @HttpCode(201)
      @ContentType('application/pdf')
      @ResponseSchema(ModelDto, { statusCode: 400, contentType: 'text/csv' })
      responseSchemaDecoratorAndSchema() {
        return;
      }

      @Get('/responseSchemaModelAsString')
      @ResponseSchema('MyModelName', {
        contentType: 'text/csv',
        statusCode: 400,
      })
      responseSchemaModelAsString() {
        return;
      }

      @Get('/responseSchemaNotOverwritingInnerOpenApiDecorator')
      @ResponseSchema('MyModelName', {
        contentType: 'text/csv',
        statusCode: 400,
      })
      @OpenAPI({ description: 'somedescription' })
      responseSchemaNotOverwritingInnerOpenApiDecorator() {
        return;
      }

      @Get('/responseSchemaNotOverwritingOuterOpenApiDecorator')
      @OpenAPI({ description: 'somedescription' })
      @ResponseSchema('MyModelName', {
        contentType: 'text/csv',
        statusCode: 400,
      })
      responseSchemaNotOverwritingOuterOpenApiDecorator() {
        return;
      }

      @Get('/multipleResponseSchemas')
      @ResponseSchema('MySuccessObject', {
        description: 'Some successful response object',
        statusCode: 200,
      })
      @ResponseSchema('BadRequestErrorObject', {
        contentType: 'text/html',
        statusCode: 400,
      })
      @ResponseSchema('NotFoundErrorObject', {
        contentType: 'text/csv',
        statusCode: 404,
      })
      multipleResponseSchemas() {
        return;
      }

      @Get('/twoResponseSchemaSameStatusCode')
      @ResponseSchema('SuccessObject1')
      @ResponseSchema('SuccessObject2')
      twoResponseSchemasSameStatusCode() {
        return;
      }

      @Get('/threeResponseSchemaSameStatusCode')
      @ResponseSchema('SuccessObject1')
      @ResponseSchema('SuccessObject2')
      @ResponseSchema('SuccessObject3')
      threeResponseSchemasSameStatusCode() {
        return;
      }

      @Get('/twoResponseSchemaSameStatusCodeWithOneArraySchema')
      @ResponseSchema('SuccessObjects1', { isArray: true })
      @ResponseSchema('SuccessObject2')
      twoResponseSchemaSameStatusCodeWithOneArraySchema() {
        return;
      }

      @Get('/fourResponseSchemasMixedStatusCodeWithTwoArraySchemas')
      @ResponseSchema('SuccessObjects1', { isArray: true })
      @ResponseSchema('CreatedObject2', { statusCode: 201 })
      @ResponseSchema('CreatedObjects3', { statusCode: 201, isArray: true })
      @ResponseSchema('BadRequestObject4', { statusCode: 400 })
      fourResponseSchemasMixedStatusCodeWithTwoArraySchemas() {
        return;
      }
    }

    @Controller('/usershtml')
    class UsersHtmlController {
      @Get('/responseSchemaDefaultsHtml')
      @ResponseSchema(ModelDto)
      responseSchemaDefaultsHtml() {
        return;
      }
    }

    const document = await documentOf(
      { controllers: [UsersController, UsersHtmlController] },
      { document: { components: { schemas: Object.fromEntries(NAMED_SCHEMAS.map(name => [name, {}])) } } },
    );
    operations = operationsById(document);
  });

  it('merges keywords defined in @OpenAPI decorator into operation', () => {
    expect(operation('listUsers').description).toEqual('List all users');
  });

  it('applies @OpenAPI decorator function parameter to operation', () => {
    expect(operation('getUser').tags).toEqual(['Users', 'custom-tag']);
  });

  it('merges consecutive @OpenAPI object parameters top-down', () => {
    const merged = operation('multipleOpenAPIsWithObjectParam');
    expect(merged.summary).toEqual('Some summary');
    expect(merged.description).toEqual('Some description');
    expect(merged['x-custom-key']).toEqual('Custom value');
  });

  it('applies consecutive @OpenAPI function parameters top-down', () => {
    const applied = operation('multipleOpenAPIsWithFunctionParam');
    expect(applied.summary).toEqual('Some summary');
    expect(applied.description).toEqual('Some description');
    expect(applied['x-custom-key']).toEqual(20);
  });

  it('merges and applies consecutive @OpenAPI object and function parameters top-down', () => {
    const applied = operation('multipleOpenAPIsWithMixedParam');
    expect(applied.summary).toEqual('Some summary');
    expect(applied.description).toEqual('Some description');
    expect(applied['x-custom-key']).toEqual(20);
  });

  it('applies @ResponseSchema merging in response schema into source metadata', () => {
    // ensure other metadata doesnt get overwritten by decorator
    expect(operation('responseSchemaDefaults').operationId).toEqual('UsersController.responseSchemaDefaults');
  });

  it('applies @ResponseSchema using default contentType and statusCode', () => {
    expect(operation('responseSchemaDefaults').responses).toEqual({
      '200': {
        content: { 'application/json': { schema: { $ref: '#/components/schemas/ModelDto' } } },
        description: 'OK',
      },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('applies @ResponseSchema using contentType and statusCode from options object', () => {
    expect(operation('responseSchemaOptions').responses).toEqual({
      '200': {
        content: { 'application/json': {} },
        description: 'OK',
      },
      '400': {
        content: { 'text/csv': { schema: { $ref: '#/components/schemas/ModelDto' } } },
        description: 'Bad request',
      },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('applies @ResponseSchema using contentType and statusCode from decorators', () => {
    expect(responseOf(operation('responseSchemaDecorators'), '201').content?.['application/pdf']).toEqual({
      schema: { $ref: '#/components/schemas/ModelDto' },
    });
  });

  it('applies @ResponseSchema using isArray flag set to true', () => {
    expect(responseOf(operation('responseSchemaArray'), '200').content?.['application/json']).toEqual({
      schema: { items: { $ref: '#/components/schemas/ModelDto' }, type: 'array' },
    });
  });

  it('applies @ResponseSchema using contentType and statusCode from options object, overruling options from RC decorators', () => {
    expect(operation('responseSchemaDecoratorAndSchema').responses).toEqual({
      '201': {
        content: { 'application/pdf': {} },
        description: 'Created',
      },
      '400': {
        content: { 'text/csv': { schema: { $ref: '#/components/schemas/ModelDto' } } },
        description: 'Bad Request',
      },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('applies @ResponseSchema using a string as ModelName', () => {
    expect(operation('responseSchemaModelAsString').responses).toEqual({
      '200': {
        content: { 'application/json': {} },
        description: 'OK',
      },
      '400': {
        content: { 'text/csv': { schema: { $ref: '#/components/schemas/MyModelName' } } },
        description: 'Bad Request',
      },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('applies @ResponseSchema while retaining inner OpenAPI decorator', () => {
    const retained = operation('responseSchemaNotOverwritingInnerOpenApiDecorator');
    expect(retained.description).toEqual('somedescription');
    expect(retained.responses).toEqual({
      '200': {
        content: { 'application/json': {} },
        description: 'OK',
      },
      '400': {
        content: { 'text/csv': { schema: { $ref: '#/components/schemas/MyModelName' } } },
        description: 'Bad Request',
      },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('applies @ResponseSchema while retaining outer OpenAPI decorator', () => {
    const retained = operation('responseSchemaNotOverwritingOuterOpenApiDecorator');
    expect(retained.description).toEqual('somedescription');
    expect(retained.responses).toEqual({
      '200': {
        content: { 'application/json': {} },
        description: 'OK',
      },
      '400': {
        content: { 'text/csv': { schema: { $ref: '#/components/schemas/MyModelName' } } },
        description: 'Bad Request',
      },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('does not apply @ResponseSchema if empty ModelName is passed', () => {
    // 5.0.1 ignored the decorator; it now names the mistake where it is written.
    expect(() => ResponseSchema('', { statusCode: 400, contentType: 'text/csv' })).toThrow(
      new TypeError(
        '@ResponseSchema() takes a class, such as UserDto or String, or the name of a schema that the document option ' +
          'gives; it got an empty name.',
      ),
    );
  });

  it('applies @ResponseSchema using default contentType and statusCode from @Controller (non-json)', () => {
    expect(operations['UsersHtmlController.responseSchemaDefaultsHtml']?.responses).toEqual({
      '200': {
        content: { 'text/html; charset=utf-8': { schema: { $ref: '#/components/schemas/ModelDto' } } },
        description: 'OK',
      },
      ...TEXT_ERROR_RESPONSES,
    });
  });

  it('applies multiple @ResponseSchema on a single handler', () => {
    expect(operation('multipleResponseSchemas').responses).toEqual({
      '200': {
        content: { 'application/json': { schema: { $ref: '#/components/schemas/MySuccessObject' } } },
        description: 'Some successful response object',
      },
      '400': {
        content: { 'text/html': { schema: { $ref: '#/components/schemas/BadRequestErrorObject' } } },
        description: 'Bad Request',
      },
      '404': {
        content: { 'text/csv': { schema: { $ref: '#/components/schemas/NotFoundErrorObject' } } },
        description: 'Not Found',
      },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('applies two @ResponseSchema with same status code', () => {
    expect(operation('twoResponseSchemasSameStatusCode').responses).toEqual({
      '200': {
        content: {
          'application/json': {
            schema: {
              oneOf: [{ $ref: '#/components/schemas/SuccessObject1' }, { $ref: '#/components/schemas/SuccessObject2' }],
            },
          },
        },
        description: 'OK',
      },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('applies three @ResponseSchema with same status code', () => {
    expect(operation('threeResponseSchemasSameStatusCode').responses).toEqual({
      '200': {
        content: {
          'application/json': {
            schema: {
              oneOf: [
                { $ref: '#/components/schemas/SuccessObject1' },
                { $ref: '#/components/schemas/SuccessObject2' },
                { $ref: '#/components/schemas/SuccessObject3' },
              ],
            },
          },
        },
        description: 'OK',
      },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('applies two @ResponseSchema with same status code, where one of them is an array', () => {
    expect(operation('twoResponseSchemaSameStatusCodeWithOneArraySchema').responses).toEqual({
      '200': {
        content: {
          'application/json': {
            schema: {
              oneOf: [
                { items: { $ref: '#/components/schemas/SuccessObjects1' }, type: 'array' },
                { $ref: '#/components/schemas/SuccessObject2' },
              ],
            },
          },
        },
        description: 'OK',
      },
      ...JSON_ERROR_RESPONSES,
    });
  });

  it('applies four @ResponseSchema with mixed status code, where two of them are arrays', () => {
    expect(operation('fourResponseSchemasMixedStatusCodeWithTwoArraySchemas').responses).toEqual({
      '200': {
        content: {
          'application/json': {
            schema: { items: { $ref: '#/components/schemas/SuccessObjects1' }, type: 'array' },
          },
        },
        description: 'OK',
      },
      '201': {
        content: {
          'application/json': {
            schema: {
              oneOf: [
                { $ref: '#/components/schemas/CreatedObject2' },
                { items: { $ref: '#/components/schemas/CreatedObjects3' }, type: 'array' },
              ],
            },
          },
        },
        description: 'Created',
      },
      '400': {
        content: { 'application/json': { schema: { $ref: '#/components/schemas/BadRequestObject4' } } },
        description: 'Bad Request',
      },
      ...JSON_ERROR_RESPONSES,
    });
  });
});

describe('@OpenAPI-decorated class', () => {
  let operations: Record<string, OperationObject>;

  beforeEach(async () => {
    getMetadataArgsStorage().reset();

    @OpenAPI({
      externalDocs: { url: 'http://docs.com' },
    })
    @Controller('/items')
    @OpenAPI({
      description: 'Common description',
      security: [{ basicAuth: [] }],
    })
    class Item {
      @Get('/')
      @OpenAPI({
        description: 'List all items',
        summary: 'Method-specific summary',
      })
      listItems() {
        return;
      }

      // 5.0.1 had both actions on GET /items, which answers only one of them.
      @Get('/:id')
      @OpenAPI(op => ({ ...op, security: [] }))
      getItem() {
        return;
      }
    }

    operations = operationsById(await documentOf({ controllers: [Item] }));
  });

  it('applies controller OpenAPI props to each method with method-specific props taking precedence', () => {
    expect(operations['Item.listItems']).toEqual(
      expect.objectContaining({
        description: 'List all items',
        externalDocs: { url: 'http://docs.com' },
        security: [{ basicAuth: [] }],
        summary: 'Method-specific summary',
      }),
    );

    expect(operations['Item.getItem']).toEqual(
      expect.objectContaining({
        description: 'Common description',
        externalDocs: { url: 'http://docs.com' },
        security: [],
        summary: 'Get item',
      }),
    );
  });
});
