import { IsString } from '@kken94/class-validator';
import { z } from 'zod';
import {
  Body,
  BodyParam,
  Get,
  getMetadataArgsStorage,
  JsonController,
  Param,
  Params,
  Post,
  QueryParam,
  QueryParams,
  type StandardSchemaV1,
} from '../../src';
import { routingControllersToSpec, type ParameterObject } from '../../src/openapi';
import { classSchemasOf, documentOf, operationsById, requestBodyOf } from '../utilities/openapi';
import { anything, standardSchema } from '../utilities/schemas';

// The document describes a parameter with a schema by the JSON Schema of its validator, from Standard JSON Schema,
// and leaves it open when the validator has none. The definitions of such schemas join the component schemas.

const Address = z.object({ city: z.string() }).meta({ id: 'Address' });

class Tag {
  @IsString()
  name: string;
}

describe('the OpenAPI document of the parameters with a schema', () => {
  beforeEach(() => {
    getMetadataArgsStorage().reset();
  });

  it('describes a body with the JSON Schema of its validator, whose definitions become components', async () => {
    const NewUser = z.object({ email: z.email(), address: Address, tags: z.array(z.string()).optional() });

    @JsonController('/users')
    class UserController {
      @Post('/')
      create(@Body({ schema: NewUser, required: true }) user: unknown): unknown {
        return user;
      }
    }

    const document = await documentOf({ controllers: [UserController] });

    expect(requestBodyOf(operationsById(document)['UserController.create'])).toEqual({
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              email: expect.objectContaining({ type: 'string', format: 'email' }) as unknown,
              address: { $ref: '#/components/schemas/Address' },
              tags: { type: 'array', items: { type: 'string' } },
            },
            required: ['email', 'address'],
          },
        },
      },
      required: true,
    });
    expect(classSchemasOf(document)).toEqual({
      Address: {
        type: 'object',
        properties: { city: { type: 'string' } },
        required: ['city'],
      },
    });
  });

  it('leaves the value open when the validator has no JSON Schema, or cannot give one', async () => {
    const throwing = standardSchema(value => ({ value }), {
      jsonSchema: () => {
        throw new Error('This type has no JSON Schema.');
      },
    });
    const notAnObject = standardSchema(value => ({ value }), {
      jsonSchema: () => 'string' as unknown as Record<string, unknown>,
    });

    @JsonController('/items')
    class ItemController {
      @Get('/:id')
      get(
        @Param('id', { schema: anything() }) id: unknown,
        @QueryParam('sort', { schema: throwing }) sort: unknown,
        @QueryParam('page', { schema: notAnObject }) page: unknown,
      ): unknown {
        return { id, sort, page };
      }
    }

    const document = await documentOf({ controllers: [ItemController] });

    expect(operationsById(document)['ItemController.get']?.parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
      { name: 'sort', in: 'query', required: false, schema: {} },
      { name: 'page', in: 'query', required: false, schema: {} },
    ]);
  });

  it('describes a value parsed as JSON as JSON content', async () => {
    @JsonController('/items')
    class ItemController {
      @Get('/')
      list(@QueryParam('filter', { schema: z.object({ tag: z.string() }), parse: true }) filter: unknown): unknown {
        return filter;
      }
    }

    const document = await documentOf({ controllers: [ItemController] });

    expect(operationsById(document)['ItemController.list']?.parameters).toEqual([
      {
        name: 'filter',
        in: 'query',
        required: false,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: { tag: { type: 'string' } },
              required: ['tag'],
            },
          },
        },
      },
    ]);
  });

  it('gives a decorator of an object of values one parameter per property of its object schema', async () => {
    const Query = z.object({ page: z.coerce.number().int(), sort: z.string().optional() });

    @JsonController('/items')
    class ItemController {
      @Get('/:kind/:id')
      list(
        @QueryParams({ schema: Query }) query: unknown,
        @Params({ schema: z.object({ kind: z.string(), id: z.uuid() }) }) params: unknown,
        @QueryParams({ schema: z.string() }) notAnObject: unknown,
      ): unknown {
        return { query, params, notAnObject };
      }
    }

    const document = await documentOf({ controllers: [ItemController] });
    const parameters = operationsById(document)['ItemController.list']?.parameters;

    expect(parameters).toEqual([
      { name: 'kind', in: 'path', required: true, schema: { type: 'string' } },
      { name: 'id', in: 'path', required: true, schema: expect.objectContaining({ format: 'uuid' }) as unknown },
      {
        name: 'page',
        in: 'query',
        required: true,
        schema: { type: 'integer', minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER },
      },
      { name: 'sort', in: 'query', required: false, schema: { type: 'string' } },
    ]);
  });

  it('describes a body parameter as a property of the body', async () => {
    @JsonController('/items')
    class ItemController {
      @Post('/')
      create(@BodyParam('count', { schema: z.number().int(), required: true }) count: number): unknown {
        return count;
      }
    }

    const document = await documentOf({ controllers: [ItemController] });

    expect(requestBodyOf(operationsById(document)['ItemController.create'])).toEqual({
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              count: { type: 'integer', minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER },
            },
            required: ['count'],
          },
        },
      },
      required: true,
    });
  });

  it('moves a schema that refers to its root to the components, named after its parameter', async () => {
    const Tree: z.ZodType<{ name: string; children?: unknown[] }> = z.object({
      name: z.string(),
      get children() {
        return z.array(Tree).optional();
      },
    });

    @JsonController('/trees')
    class TreeController {
      @Post('/')
      create(@Body({ schema: Tree }) tree: unknown): unknown {
        return tree;
      }

      @Post('/copy')
      copy(@Body({ schema: Tree }) tree: unknown): unknown {
        return tree;
      }
    }

    const document = await documentOf({ controllers: [TreeController] });
    const operations = operationsById(document);

    expect(requestBodyOf(operations['TreeController.create']).content).toEqual({
      'application/json': { schema: { $ref: '#/components/schemas/TreeController.create.body' } },
    });
    expect(requestBodyOf(operations['TreeController.copy']).content).toEqual({
      'application/json': { schema: { $ref: '#/components/schemas/TreeController.create.body' } },
    });
    expect(classSchemasOf(document)).toEqual({
      'TreeController.create.body': {
        type: 'object',
        properties: {
          name: { type: 'string' },
          children: { type: 'array', items: { $ref: '#/components/schemas/TreeController.create.body' } },
        },
        required: ['name'],
      },
    });
  });

  it('names the definitions as components can be named, and numbers a name that another schema has', async () => {
    const Node = z
      .object({
        name: z.string(),
        get next() {
          return Node.optional();
        },
      })
      .meta({ id: 'Tag Node/x' });
    const OtherAddress = z.object({ street: z.string() }).meta({ id: 'Address' });
    const ThirdAddress = z.object({ town: z.string() }).meta({ id: 'Address' });
    const NamedTag = z.object({ label: z.string() }).meta({ id: 'Tag' });

    @JsonController('/items')
    class ItemController {
      @Post('/')
      create(
        @Body({ schema: z.object({ node: Node, address: Address, tag: NamedTag }) }) item: unknown,
        @QueryParam('tag', { type: Tag }) tag: Tag,
      ): unknown {
        return { item, tag };
      }

      @Post('/other')
      other(@Body({ schema: z.object({ work: OtherAddress }) }) item: unknown): unknown {
        return item;
      }

      @Post('/third')
      third(@Body({ schema: z.object({ holiday: ThirdAddress }) }) item: unknown): unknown {
        return item;
      }

      @Post('/again')
      again(@Body({ schema: z.object({ home: Address }) }) item: unknown): unknown {
        return item;
      }
    }

    const document = await documentOf({ controllers: [ItemController] });
    const operations = operationsById(document);
    const schemas = classSchemasOf(document);

    // Those of the validators and those of the classes, in the order of their names.
    expect(Object.keys(schemas)).toEqual(['Address', 'Address2', 'Address3', 'Tag', 'Tag2', 'Tag_Node_x']);
    expect(schemas.Tag2).toEqual({
      type: 'object',
      properties: { label: { type: 'string' } },
      required: ['label'],
    });
    expect(schemas.Tag_Node_x).toMatchObject({
      properties: { next: { $ref: '#/components/schemas/Tag_Node_x' } },
    });
    expect(requestBodyOf(operations['ItemController.create']).content['application/json']?.schema).toMatchObject({
      properties: {
        node: { $ref: '#/components/schemas/Tag_Node_x' },
        address: { $ref: '#/components/schemas/Address' },
        tag: { $ref: '#/components/schemas/Tag2' },
      },
    });
    expect(requestBodyOf(operations['ItemController.other']).content['application/json']?.schema).toMatchObject({
      properties: { work: { $ref: '#/components/schemas/Address2' } },
    });
    expect(requestBodyOf(operations['ItemController.third']).content['application/json']?.schema).toMatchObject({
      properties: { holiday: { $ref: '#/components/schemas/Address3' } },
    });
    expect(requestBodyOf(operations['ItemController.again']).content['application/json']?.schema).toMatchObject({
      properties: { home: { $ref: '#/components/schemas/Address' } },
    });
  });

  it('takes the properties of the object schemas that are definitions themselves', async () => {
    @JsonController('/items')
    class ItemController {
      @Get('/')
      list(@QueryParams({ schema: z.object({ page: z.string() }).meta({ id: 'PageQuery' }) }) query: unknown): unknown {
        return query;
      }

      @Get('/search')
      search(
        @QueryParams({ schema: z.object({ text: z.string() }).meta({ id: 'SearchQuery' }) }) query: unknown,
      ): unknown {
        return query;
      }
    }

    const document = await documentOf({ controllers: [ItemController] });

    expect(operationsById(document)['ItemController.list']?.parameters).toEqual([
      { name: 'page', in: 'query', required: true, schema: { type: 'string' } },
    ]);
    expect(operationsById(document)['ItemController.search']?.parameters).toEqual([
      { name: 'text', in: 'query', required: true, schema: { type: 'string' } },
    ]);
  });

  it('takes the properties that an object schema gets from the schemas that it refers to or combines', async () => {
    const Page = z.object({ page: z.string() }).meta({ id: 'Page' });
    const Filter = z.object({ text: z.string().optional() }).meta({ id: 'Filter' });
    const bags: Record<string, StandardSchemaV1> = {
      described: Page.describe('A page.'),
      // A name over another one: its definition refers to that of the first.
      renamed: Page.meta({ id: 'FirstPage' }),
      combined: Page.and(Filter).and(z.object({ sort: z.string() })),
      // The definitions refer to each other, and one of the members is no object.
      circular: standardSchema(value => ({ value }), {
        jsonSchema: () => ({
          $ref: '#/$defs/One',
          $defs: {
            One: { $ref: '#/$defs/Two', properties: { one: { type: 'string' } } },
            Two: { allOf: [true, { $ref: '#/$defs/One' }], properties: { two: { type: 'string' } }, required: ['two'] },
          },
        }),
      }),
      // JSON Schema has a list of schemas in allOf, and a hand-written converter can be wrong.
      malformed: standardSchema(value => ({ value }), {
        jsonSchema: () => ({ allOf: { $ref: '#' }, properties: [], required: 'all' }),
      }),
    };
    const parametersOf = async (schema: StandardSchemaV1): Promise<unknown> => {
      @JsonController('/items')
      class ItemController {
        @Get('/')
        list(@QueryParams({ schema }) query: unknown): unknown {
          return query;
        }
      }
      const operation = operationsById(await documentOf({ controllers: [ItemController] }))['ItemController.list'];
      const parameters = operation?.parameters as ParameterObject[] | undefined;
      return parameters?.map(({ name, required }) => [name, required]);
    };

    expect(
      Object.fromEntries(
        await Promise.all(Object.entries(bags).map(async ([name, schema]) => [name, await parametersOf(schema)])),
      ),
    ).toEqual({
      described: [['page', true]],
      renamed: [['page', true]],
      combined: [
        ['sort', true],
        ['page', true],
        ['text', false],
      ],
      circular: [
        ['one', false],
        ['two', true],
      ],
      malformed: undefined,
    });
  });

  it('describes a property that several schemas have with all of them, whose values the server asks for', async () => {
    const Page = z.object({ sort: z.string(), page: z.int32() }).meta({ id: 'Page' });
    const Sorted = z.object({ sort: z.enum(['asc', 'desc']), page: z.int32() }).meta({ id: 'Sorted' });
    const referring = standardSchema(value => ({ value }), {
      jsonSchema: () => ({
        properties: { sort: { type: 'string', enum: ['asc', 'desc'] } },
        allOf: [{ $ref: '#/$defs/Page' }],
        $defs: { Page: { properties: { sort: { type: 'string' } } } },
      }),
    });
    const text = { type: 'string' };
    const order = { type: 'string', enum: ['asc', 'desc'] };

    @JsonController('/items')
    class ItemController {
      @Get('/sorted')
      sorted(@QueryParams({ schema: Sorted.and(Page) }) query: unknown): unknown {
        return query;
      }

      @Get('/paged')
      paged(@QueryParams({ schema: Page.and(Sorted) }) query: unknown): unknown {
        return query;
      }

      @Get('/referring')
      referring(@QueryParams({ schema: referring }) query: unknown): unknown {
        return query;
      }
    }

    const operations = operationsById(await documentOf({ controllers: [ItemController] }));
    const schemasOf = (id: string): unknown =>
      (operations[id]?.parameters as ParameterObject[]).map(({ name, schema }) => [name, schema]);
    const page = ['page', { type: 'integer', minimum: -2147483648, maximum: 2147483647 }];
    expect(schemasOf('ItemController.sorted')).toEqual([['sort', { allOf: [order, text] }], page]);
    expect(schemasOf('ItemController.paged')).toEqual([['sort', { allOf: [text, order] }], page]);
    expect(schemasOf('ItemController.referring')).toEqual([['sort', { allOf: [order, text] }]]);
  });

  it('numbers a definition that has the name of a schema of the error bodies', async () => {
    const [Details, Failure, Issue] = ['ProblemDetails', 'ValidationError', 'SchemaIssue'].map(id =>
      z.object({ [id]: z.string() }).meta({ id }),
    );

    @JsonController('/items')
    class ItemController {
      @Post('/')
      create(@Body({ schema: z.object({ details: Details, failure: Failure, issue: Issue }) }) item: unknown): unknown {
        return item;
      }
    }

    const { components } = await documentOf({ controllers: [ItemController] });

    for (const name of ['ProblemDetails', 'ValidationError', 'SchemaIssue']) {
      expect(components?.schemas?.[`${name}2`]).toHaveProperty(['properties', name]);
      expect(components?.schemas?.[name]).not.toHaveProperty(['properties', name]);
    }
  });

  it('rewrites the references that point into the definitions and into the root, and keeps the others', async () => {
    const handWritten = standardSchema(value => ({ value }), {
      jsonSchema: () => ({
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: {
          first: { $ref: '#/properties/second' },
          second: { $ref: '#/$defs/100%25/properties/name' },
          third: { $ref: '#/$defs/' },
          fourth: { $ref: '#/$defs/50%' },
          fifth: { $ref: '#/$defs/a~0b' },
        },
        $defs: {
          '100%': { type: 'object', properties: { name: { type: 'string' } } },
          '': { type: 'number' },
          '50%': { type: 'boolean' },
          'a~b': { type: 'null' },
        },
      }),
    });

    @JsonController('/items')
    class ItemController {
      @Post('/')
      create(@Body({ schema: handWritten }) item: unknown): unknown {
        return item;
      }
    }

    const document = await documentOf({ controllers: [ItemController] });

    expect(requestBodyOf(operationsById(document)['ItemController.create']).content).toEqual({
      'application/json': { schema: { $ref: '#/components/schemas/ItemController.create.body' } },
    });
    expect(classSchemasOf(document)).toEqual({
      '100_': { type: 'object', properties: { name: { type: 'string' } } },
      '50_': { type: 'boolean' },
      a_b: { type: 'null' },
      'ItemController.create.body': {
        type: 'object',
        properties: {
          first: { $ref: '#/components/schemas/ItemController.create.body/properties/second' },
          second: { $ref: '#/components/schemas/100_/properties/name' },
          third: { $ref: '#/components/schemas/Schema' },
          fourth: { $ref: '#/components/schemas/50_' },
          fifth: { $ref: '#/components/schemas/a_b' },
        },
      },
      Schema: { type: 'number' },
    });
  });

  it('keeps the references to other documents and to anchors, next to one to the root', () => {
    const properties = { link: { $ref: 'https://example.com/schemas/link.json' }, anchor: { $ref: '#link' } };
    const linked = standardSchema(value => ({ value }), {
      jsonSchema: () => ({ type: 'object', properties: { ...properties, next: { $ref: '#' } } }),
    });

    @JsonController('/items')
    class ItemController {
      @Post('/')
      create(@Body({ schema: linked }) item: unknown): unknown {
        return item;
      }
    }

    const document = routingControllersToSpec({ controllers: [ItemController] });

    const root = { $ref: '#/components/schemas/ItemController.create.body' };
    expect(requestBodyOf(operationsById(document)['ItemController.create']).content).toEqual({
      'application/json': { schema: root },
    });
    expect(classSchemasOf(document)).toEqual({
      'ItemController.create.body': { type: 'object', properties: { ...properties, next: root } },
    });
  });

  it('keeps a reference to a definition that the schema lacks, which the document cannot resolve', () => {
    const broken = standardSchema(value => ({ value }), {
      jsonSchema: () => ({ type: 'object', properties: { a: { $ref: '#/$defs/Missing' } } }),
    });

    @JsonController('/items')
    class ItemController {
      @Post('/')
      create(@Body({ schema: broken }) item: unknown): unknown {
        return item;
      }
    }

    expect(() => routingControllersToSpec({ controllers: [ItemController] })).toThrow(
      'The document references parts that it does not have: #/$defs/Missing.',
    );
  });

  it('shares a name only between definitions that refer to the same schemas', async () => {
    const OuterA = z.object({ inner: z.string().meta({ id: 'Inner' }) }).meta({ id: 'Outer' });
    const OuterB = z.object({ inner: z.number().meta({ id: 'Inner' }) }).meta({ id: 'Outer' });

    @JsonController('/items')
    class ItemController {
      @Post('/a')
      a(@Body({ schema: z.object({ outer: OuterA }) }) item: unknown): unknown {
        return item;
      }

      @Post('/b')
      b(@Body({ schema: z.object({ outer: OuterB }) }) item: unknown): unknown {
        return item;
      }
    }

    const document = await documentOf({ controllers: [ItemController] });

    expect(classSchemasOf(document)).toEqual({
      Inner: { type: 'string' },
      Inner2: { type: 'number' },
      Outer: {
        type: 'object',
        properties: { inner: { $ref: '#/components/schemas/Inner' } },
        required: ['inner'],
      },
      Outer2: {
        type: 'object',
        properties: { inner: { $ref: '#/components/schemas/Inner2' } },
        required: ['inner'],
      },
    });
  });
});
