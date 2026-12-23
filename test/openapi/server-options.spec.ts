import { Discriminator, Exclude, Expose, snakeCaseNaming, Type } from '@kken94/class-transformer';
import {
  AnyOf,
  IsArray,
  IsBoolean,
  IsDefined,
  IsInt,
  IsNullable,
  IsNumber,
  IsString,
  MaxLength,
  ValidateNested,
} from '@kken94/class-validator';
import { JSONSchema } from '@kken94/class-validator/json-schema';
import {
  Body,
  CookieParams,
  Get,
  HeaderParams,
  JsonController,
  Params,
  Post,
  QueryParams,
  ResponseClassTransformOptions,
  type AnyClass,
  type RoutingControllersOptions,
} from '../../src';
import { ResponseSchema, type OpenApiOptions, type ParameterObject } from '../../src/openapi';
import { drivers } from '../utilities/drivers';
import { listen } from '../utilities/listen';
import { classSchemasOf, documentOf, operationsById } from '../utilities/openapi';

// The options of the server say what its requests and its responses look like, and the document describes those: the
// names, the groups and the versions of class-transformer, and the groups of class-validator.

describe('the schemas of the document', () => {
  /**
   * The schemas of a class that a request gives and a response sends.
   */
  async function schemasOf(
    cls: AnyClass,
    options: RoutingControllersOptions,
    openApi?: OpenApiOptions,
  ): Promise<unknown> {
    @JsonController('/values')
    class ValueController {
      @Post('/')
      @ResponseSchema(cls)
      add(@Body({ type: cls }) value: unknown): unknown {
        return value;
      }
    }
    return classSchemasOf(await documentOf({ ...options, controllers: [ValueController] }, openApi));
  }

  class UserDto {
    @IsString()
    firstName!: string;

    @Expose({ groups: ['admin'] })
    @IsString()
    adminNote!: string;

    @Expose({ since: 2 })
    @IsInt()
    loginCount!: number;

    @IsNullable()
    @IsString()
    nickName!: string | null;
  }

  const text = { type: 'string' };
  const nullable = { type: ['string', 'null'] };
  const count = { type: 'integer' };
  const plain = {
    type: 'object',
    properties: { firstName: text, loginCount: count, nickName: nullable },
    required: ['firstName', 'loginCount', 'nickName'],
  };

  it('have the names, the groups and the versions that the options of the server give to class-transformer', async () => {
    const options = { namingPolicy: snakeCaseNaming, groups: ['admin'], version: 1 };
    const named = {
      type: 'object',
      properties: { first_name: text, admin_note: text, nick_name: nullable },
      required: ['first_name', 'admin_note', 'nick_name'],
    };

    expect(await schemasOf(UserDto, {})).toEqual({ UserDto: plain });
    expect(await schemasOf(UserDto, { plainToInstanceOptions: options, instanceToPlainOptions: options })).toEqual({
      UserDto: named,
    });
    // The requests and the responses, each with their own.
    expect(await schemasOf(UserDto, { plainToInstanceOptions: options })).toEqual({
      UserDto: named,
      UserDtoOutput: plain,
    });
    expect(await schemasOf(UserDto, { instanceToPlainOptions: options })).toEqual({
      UserDto: plain,
      UserDtoOutput: named,
    });
  });

  it('leave the null fields out of the responses that have none', async () => {
    expect(await schemasOf(UserDto, { instanceToPlainOptions: { exposeNullFields: false } })).toEqual({
      UserDto: plain,
      UserDtoOutput: {
        type: 'object',
        properties: { firstName: text, loginCount: count, nickName: text },
        required: ['firstName', 'loginCount'],
      },
    });
  });

  it('give a request the values of the class for what it leaves out, which a response always has', async () => {
    class PageDto {
      @IsInt()
      size = 20;
    }

    expect(await schemasOf(PageDto, {})).toEqual({
      PageDto: { type: 'object', properties: { size: { type: 'integer', default: 20 } } },
      PageDtoOutput: { type: 'object', properties: { size: count }, required: ['size'] },
    });
  });

  it('have the names of the classes without class-transformer', async () => {
    const options = {
      plainToInstanceOptions: { namingPolicy: snakeCaseNaming },
      instanceToPlainOptions: { version: 1 },
    };
    const own = {
      type: 'object',
      properties: { firstName: text, adminNote: text, loginCount: count, nickName: nullable },
      required: ['firstName', 'adminNote', 'loginCount', 'nickName'],
    };

    expect(await schemasOf(UserDto, { ...options, classTransformer: false })).toEqual({ UserDto: own });
    expect(await schemasOf(UserDto, options, { schemas: { classTransformerMetadataStorage: null } })).toEqual({
      UserDto: own,
    });
  });

  describe('with rules in groups', () => {
    class PostDto {
      @IsString()
      @MaxLength(50, { groups: ['create'] })
      @MaxLength(80, { groups: ['read'] })
      title!: string;

      @IsInt({ groups: ['read'] })
      views!: number;

      @IsBoolean({ always: true })
      isPublic!: boolean;

      // Without groups: with those of the validation, it applies only when their options say always.
      @IsInt()
      words!: number;
    }
    const isPublic = { type: 'boolean' };
    const all = {
      type: 'object',
      properties: { title: { type: 'string', maxLength: 50 }, views: count, isPublic, words: count },
      required: ['title', 'views', 'isPublic', 'words'],
    };
    const created = {
      type: 'object',
      properties: { title: { type: 'string', maxLength: 50 }, isPublic, words: count },
      required: ['title', 'isPublic', 'words'],
    };

    it('follow those of the validation of the requests, and those of the validation of the responses', async () => {
      const validation = { groups: ['create'], always: true };
      const read = {
        type: 'object',
        properties: { title: { type: 'string', maxLength: 80 }, views: count, isPublic },
        required: ['title', 'views', 'isPublic'],
      };

      expect(await schemasOf(PostDto, {})).toEqual({ PostDto: all });
      expect(await schemasOf(PostDto, { validation })).toEqual({ PostDto: created, PostDtoOutput: all });
      // Without options of its own, the validation of the responses checks the rules of every group.
      expect(await schemasOf(PostDto, { validation, responseValidation: true })).toEqual({
        PostDto: created,
        PostDtoOutput: all,
      });
      expect(await schemasOf(PostDto, { validation, responseValidation: { groups: ['read'] } })).toEqual({
        PostDto: created,
        PostDtoOutput: read,
      });
    });

    it('follow its strictGroups and its skipMissingProperties', async () => {
      class CommentDto {
        @IsDefined()
        @IsString()
        text!: string;

        @IsInt()
        likes!: number;

        @IsInt({ groups: ['read'] })
        views!: number;
      }
      const defined = { type: 'string', not: { type: 'null' } };
      const likes = { type: ['integer', 'null'] };

      expect(
        await schemasOf(CommentDto, {
          validation: { strictGroups: true },
          responseValidation: { skipMissingProperties: true },
        }),
      ).toEqual({
        CommentDto: {
          type: 'object',
          properties: { text: defined, likes: count },
          required: ['text', 'likes'],
        },
        CommentDtoOutput: {
          type: 'object',
          properties: { text: defined, likes, views: likes },
          required: ['text'],
        },
      });
    });

    it('take what the schemas option gives before what the server gives, for both', async () => {
      const options = { validation: { groups: ['read'] }, responseValidation: { strictGroups: true } };

      expect(await schemasOf(PostDto, options, { schemas: { groups: ['create'], always: true } })).toEqual({
        PostDto: created,
      });
    });
  });

  it('do not follow the options of one parameter or of one action, since a schema describes a class once', async () => {
    const own = { namingPolicy: snakeCaseNaming };

    @JsonController('/users')
    class UserController {
      @Post('/')
      @ResponseSchema(UserDto)
      @ResponseClassTransformOptions(own)
      add(@Body({ transform: own, validate: { groups: ['admin'] } }) user: UserDto): UserDto {
        return user;
      }
    }

    expect(classSchemasOf(await documentOf({ controllers: [UserController] }))).toEqual({ UserDto: plain });
  });

  it('do not depend on the context, and ask no condition of the decorators', async () => {
    const conditions: string[] = [];
    const isHidden = (): boolean => {
      conditions.push('asked');
      return true;
    };
    class NoteDto {
      @Exclude({ toPlainOnly: true, if: isHidden })
      @IsString()
      text!: string;
    }
    const context = { user: 'Ada' };
    const options = { plainToInstanceOptions: { context }, instanceToPlainOptions: { context } };
    const expected = {
      NoteDto: { type: 'object', properties: { text }, required: ['text'] },
      // A condition may leave it out of a response.
      NoteDtoOutput: { type: 'object', properties: { text } },
    };

    expect(await schemasOf(NoteDto, options)).toEqual(expected);
    expect(await schemasOf(NoteDto, {})).toEqual(expected);
    expect(conditions).toEqual([]);
  });
});

describe('the parameters of the document', () => {
  class Address {
    @IsString()
    city!: string;
  }

  class SearchQuery {
    @IsInt()
    pageSize!: number;

    @Expose({ name: 'q' })
    @IsString()
    searchText!: string;

    @ValidateNested()
    @Type(() => Address)
    homeAddress!: Address;

    // Each of these is recorded as Object.
    @AnyOf([IsString(), [IsArray(), IsString({ each: true })]])
    sortBy!: string | string[];

    @Type(() => Number)
    @IsInt({ each: true })
    ids!: number[] | null;

    @IsDefined()
    options!: Record<string, unknown>;

    @Expose({ path: ['page', 'number'] })
    @IsInt()
    page!: number;

    @Expose({ path: ['page', 'cursor'] })
    @IsString()
    cursor!: string;

    @IsString({ each: true })
    tags!: Set<string>;
  }

  class TraceValues {
    @IsInt()
    retryCount!: number;
  }

  class UserParams {
    @IsInt()
    userId!: number;
  }

  @JsonController('/users')
  class UserController {
    @Get('/:user_id')
    get(
      @QueryParams() query: SearchQuery,
      @Params() params: UserParams,
      @HeaderParams() headers: TraceValues,
      @CookieParams() cookies: TraceValues,
    ): unknown {
      return { query, params, headers, cookies };
    }
  }

  const options = {
    controllers: [UserController],
    plainToInstanceOptions: { namingPolicy: snakeCaseNaming },
    instanceToPlainOptions: { namingPolicy: snakeCaseNaming },
  };
  const text = { type: 'string' };
  const integer = { type: 'integer' };

  async function parametersOf(): Promise<ParameterObject[]> {
    return operationsById(await documentOf(options))['UserController.get']?.parameters as ParameterObject[];
  }

  it('have the names that the server reads, and the forms that it takes', async () => {
    const query = { in: 'query', required: true };

    expect(await parametersOf()).toEqual([
      { name: 'user_id', in: 'path', required: true, schema: integer },
      { ...query, name: 'page_size', schema: integer },
      { ...query, name: 'q', schema: text },
      {
        ...query,
        name: 'home_address',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Address' } } },
      },
      { ...query, name: 'sort_by', schema: { anyOf: [text, { type: 'array', items: text }] } },
      { ...query, name: 'ids', schema: { type: 'array', items: integer } },
      { ...query, name: 'options', content: { 'application/json': { schema: { not: { type: 'null' } } } } },
      {
        ...query,
        name: 'page',
        style: 'deepObject',
        explode: true,
        schema: { type: 'object', properties: { number: integer, cursor: text }, required: ['number', 'cursor'] },
      },
      { ...query, name: 'tags', schema: { type: 'array', items: text, uniqueItems: true } },
      { name: 'retry_count', in: 'header', required: true, schema: integer },
      { name: 'retry_count', in: 'cookie', required: true, schema: integer },
    ]);
  });

  it('have the names and the types of the classes without class-transformer', async () => {
    const schemas = { classTransformerMetadataStorage: null };
    const operation = operationsById(await documentOf(options, { schemas }))['UserController.get'];
    const parameters = operation?.parameters as ParameterObject[];

    expect(parameters.map(({ name }) => name)).toEqual([
      'user_id',
      ...['pageSize', 'searchText', 'homeAddress', 'sortBy', 'ids', 'options', 'page', 'cursor', 'tags'],
      ...['retryCount', 'retryCount'],
    ]);
    expect(parameters.filter(({ content }) => content !== undefined).map(({ name }) => name)).toEqual([
      'homeAddress',
      'options',
    ]);
  });

  it.each(drivers)('are those that the server on %s reads', async (_driver, create) => {
    const values: Record<string, unknown> = {
      page_size: 20,
      q: 'sea',
      home_address: { city: 'Rome' },
      sort_by: 'name',
      ids: [5],
      options: { deep: true },
      page: { number: 2, cursor: 'abc' },
      tags: ['a', 'b'],
    };
    const search = new URLSearchParams();
    for (const { name, in: location, content, style } of await parametersOf()) {
      if (location !== 'query') continue;
      const value = values[name];
      const entries: [string, unknown][] =
        style === 'deepObject'
          ? Object.entries(value as object).map(([key, item]) => [`${name}[${key}]`, item])
          : content === undefined
            ? [value].flat().map(item => [name, item])
            : [[name, JSON.stringify(value)]];
      for (const [key, item] of entries) search.append(key, String(item));
    }

    const server = await listen(create(options));
    try {
      const headers = { retry_count: '3', cookie: 'retry_count=4' };
      const response = await fetch(`${server.url}/users/1?${search.toString()}`, { headers });

      // The naming policy writes the result as the client wrote the request.
      expect(await response.json()).toEqual({
        query: values,
        params: { user_id: 1 },
        headers: expect.objectContaining({ retry_count: 3 }),
        cookies: { retry_count: 4 },
      });
    } finally {
      await server.close();
    }
  });

  it('describe what only @JSONSchema() adds as it says, and what is inside a path only in a query', async () => {
    @JSONSchema({ properties: { sort: { type: 'string', enum: ['asc', 'desc'] } } })
    class ListValues {
      @Expose({ path: ['page', 'size'] })
      @IsInt()
      page!: number;
    }
    @JsonController('/lists')
    class ListController {
      @Get('/')
      list(@QueryParams() query: ListValues, @HeaderParams() headers: ListValues): unknown {
        return [query, headers];
      }
    }
    const page = { type: 'object', properties: { size: integer }, required: ['size'] };
    const sort = { name: 'sort', required: false, schema: { type: 'string', enum: ['asc', 'desc'] } };

    const operations = operationsById(await documentOf({ controllers: [ListController] }));

    expect(operations['ListController.list']?.parameters).toEqual([
      { name: 'page', in: 'query', required: true, style: 'deepObject', explode: true, schema: page },
      { ...sort, in: 'query' },
      { name: 'page', in: 'header', required: true, schema: page },
      { ...sort, in: 'header' },
    ]);
  });

  it('are none for a class whose discriminator chooses among others, which @OpenAPI() can describe', async () => {
    @Discriminator({
      property: 'kind',
      subTypes: () => [
        { name: 'circle', value: Circle },
        { name: 'square', value: Square },
      ],
    })
    abstract class Shape {}
    class Circle extends Shape {
      @IsNumber()
      radius!: number;
    }
    class Square extends Shape {
      @IsNumber()
      side!: number;
    }
    @JsonController('/shapes')
    class ShapeController {
      @Get('/')
      find(@QueryParams() shape: Shape): unknown {
        return shape;
      }

      // The class of one of them is described with its name.
      @Get('/circles')
      findCircle(@QueryParams() circle: Circle): unknown {
        return circle;
      }
    }

    const operations = operationsById(await documentOf({ controllers: [ShapeController] }));

    expect(operations['ShapeController.find']?.parameters).toBeUndefined();
    expect(operations['ShapeController.findCircle']?.parameters).toEqual([
      { name: 'radius', in: 'query', required: true, schema: { type: 'number' } },
      { name: 'kind', in: 'query', required: false, schema: { const: 'circle' } },
    ]);
  });
});
