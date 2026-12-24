import { Get, getMetadataArgsStorage, JsonController } from '../../src';
import * as root from '../../src';
import { OpenAPI, ResponseSchema, routingControllersToSpec, type OpenApiOptions } from '../../src/openapi';

describe('arguments of the openapi entry', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  it('explains the new signature to a call of routing-controllers-openapi 5.0.1', () => {
    const storage = getMetadataArgsStorage() as unknown as Parameters<typeof routingControllersToSpec>[0];

    expect(() => routingControllersToSpec(storage, { document: { info: { title: 'API' } } })).toThrow(
      new TypeError(
        'routingControllersToSpec() takes the options of the server first, not the metadata storage: call ' +
          'routingControllersToSpec(routingOptions, { document }) with the options given to createExpressServer() ' +
          'or createKoaServer(). The document that routing-controllers-openapi took third is the document option.',
      ),
    );
  });

  it.each([undefined, null, [], 'controllers'])('rejects the server options %p', routing => {
    expect(() => routingControllersToSpec(routing as never)).toThrow(
      new TypeError(
        'routingControllersToSpec() takes the options of the server, such as { controllers: [UsersController] }.',
      ),
    );
  });

  it('rejects options that are not an object', () => {
    expect(() => routingControllersToSpec({}, [] as never)).toThrow(
      new TypeError('The second argument of routingControllersToSpec() must be an object of options.'),
    );
  });

  it.each<[keyof OpenApiOptions, unknown, string]>([
    ['document', [], 'an array'],
    ['schemas', null, 'null'],
    ['operation', 1, '1'],
    ['operationId', 'id', "the string 'id'"],
    ['authorized', {}, 'an object'],
    ['onSkip', true, 'true'],
    ['document', () => undefined, 'a function'],
    ['onSkip', Symbol('skip'), 'a symbol'],
  ])('rejects the %s option %p', (option, value, shown) => {
    expect(() => routingControllersToSpec({}, { [option]: value })).toThrow(
      new TypeError(`The ${option} option of routingControllersToSpec() cannot be ${shown}.`),
    );
  });

  it('rejects class lists that are not lists of classes', () => {
    expect(() => routingControllersToSpec({ controllers: 'src/controllers/*.ts' as never })).toThrow(
      new TypeError('The controllers option must be an array of classes.'),
    );
    expect(() => routingControllersToSpec({}, { schemas: { classes: ['UserDto' as never] } })).toThrow(
      new TypeError(
        "The schemas.classes option lists 'UserDto', which is not a class: list the classes themselves, imported " +
          'from their modules. Directories and glob patterns are not loaded.',
      ),
    );
  });

  it('leaves the parts of the document option that are not objects as they are', () => {
    // The types refuse null there, and the test gives it on purpose, as a document read from JSON can.
    const document = routingControllersToSpec({}, { document: { paths: null as never } });
    expect(document.paths).toBeNull();
    const withNull = routingControllersToSpec({}, { document: { paths: { '/a': null as never } } });
    expect(withNull.paths).toEqual({ '/a': null });
  });

  it('gives an empty document for no controllers', () => {
    expect(routingControllersToSpec({})).toEqual({
      openapi: '3.1.1',
      info: { title: '', version: '1.0.0' },
      paths: {},
      components: { schemas: {} },
    });
  });

  it('rejects an @OpenAPI() argument that is no operation', () => {
    for (const patch of [null, [], 'description']) {
      expect(() => OpenAPI(patch as never)).toThrow(
        new TypeError('@OpenAPI() takes an operation object, or a function that returns the operation.'),
      );
    }
  });

  it('rejects the @ResponseSchema() arguments that describe no response', () => {
    expect(() => ResponseSchema(1 as never)).toThrow(
      new TypeError(
        '@ResponseSchema() takes a class, such as UserDto or String, or the name of a schema that the document option ' +
          'gives; it got number.',
      ),
    );
    // The types refuse such options, and the test gives them on purpose, as JavaScript can.
    for (const options of [null, 201, 'text/csv']) {
      expect(() => ResponseSchema(String, options as never)).toThrow(
        new TypeError('The options of @ResponseSchema() must be an object.'),
      );
    }
    expect(() => ResponseSchema(String, { statusCode: 600 })).toThrow(
      new TypeError(
        "The statusCode '600' of @ResponseSchema() is not a status of OpenAPI: give a code from 100 to 599, a range " +
          "such as '4XX', or 'default'.",
      ),
    );
    for (const statusCode of ['4XX5', 'x200', 'defaults', 'the default', '4xx', '20']) {
      expect(() => ResponseSchema(String, { statusCode: statusCode as never })).toThrow(
        `The statusCode '${statusCode}' of @ResponseSchema() is not a status of OpenAPI`,
      );
    }
    expect(() => ResponseSchema(String, { statusCode: {} as never })).toThrow(
      /^The statusCode of type object of @ResponseSchema\(\) is not a status of OpenAPI/,
    );
    for (const contentType of ['', 1 as never]) {
      expect(() => ResponseSchema(String, { contentType })).toThrow(
        new TypeError('The contentType of @ResponseSchema() must be a media type, such as application/json.'),
      );
    }
    expect(() => ResponseSchema(String, { description: 1 as never })).toThrow(
      new TypeError('The description of @ResponseSchema() must be a string.'),
    );
    expect(() => ResponseSchema(String, { isArray: 'yes' as never })).toThrow(
      new TypeError('The isArray option of @ResponseSchema() must be a boolean.'),
    );
    expect(() => ResponseSchema(String, { statusCode: '2XX' })).not.toThrow();
  });

  it('rejects @OpenAPI() and @ResponseSchema() on anything but a controller or an action', () => {
    class Model {
      name: string;
    }

    expect(() => OpenAPI({})(Model.prototype, 'name', undefined as never)).toThrow(
      new TypeError('@OpenAPI() decorates controllers and their methods, not the property Model.name.'),
    );
    expect(() => ResponseSchema(String)(Model.prototype, 'name', undefined as never)).toThrow(
      new TypeError('@ResponseSchema() decorates controllers and their methods, not the property Model.name.'),
    );
  });

  it('keeps the entries of the decorators in the storage, which reset() clears', () => {
    @JsonController('/items')
    @OpenAPI({ description: 'Items' })
    class ItemsController {
      @Get('/')
      @ResponseSchema(String)
      list() {
        return;
      }
    }

    expect(getMetadataArgsStorage().openApis).toEqual([
      { type: 'response-schema', target: ItemsController, method: 'list', value: { type: String, options: {} } },
      { type: 'open-api', target: ItemsController, method: undefined, value: { description: 'Items' } },
    ]);
    getMetadataArgsStorage().reset();
    expect(getMetadataArgsStorage().openApis).toEqual([]);
  });

  it('exports the decorators and the generator only from the openapi entry', () => {
    expect(Object.keys(root)).not.toEqual(expect.arrayContaining(['OpenAPI']));
    expect(['OpenAPI', 'ResponseSchema', 'routingControllersToSpec'].filter(name => name in root)).toEqual([]);
  });
});
