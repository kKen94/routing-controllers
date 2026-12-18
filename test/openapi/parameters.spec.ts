import { IsBoolean, IsNumber, IsOptional, IsString } from '@kken94/class-validator';
import {
  Get,
  getMetadataArgsStorage,
  HeaderParam,
  HeaderParams,
  JsonController,
  Param,
  QueryParam,
  QueryParams,
} from '../../src';
import type { OpenApiDocument, ParameterObject } from '../../src/openapi';
import { documentOf, operationsById } from '../utilities/openapi';

// The tests of routing-controllers-openapi 5.0.1's parameters.test.ts, on the API and the OpenAPI 3.1 output of the
// port. Routes are in the syntax of path-to-regexp 8, which has no inline patterns and writes an optional part as a
// group; the Authorization header, which OpenAPI ignores, is now X-Api-Key.

describe('parameters', () => {
  let document: OpenApiDocument;
  const parametersOf = (path: string): ParameterObject[] =>
    (document.paths?.[path]?.get?.parameters ?? []) as ParameterObject[];
  const inLocation = (path: string, location: string) =>
    parametersOf(path).filter(parameter => parameter.in === location);

  beforeAll(async () => {
    getMetadataArgsStorage().reset();

    class ListUsersHeaderParams {}

    class ListUsersQueryParams {
      @IsNumber()
      genderId: number;

      @IsBoolean()
      @IsOptional()
      isPretty: boolean;

      @IsString({ each: true })
      types: string[];
    }

    @JsonController('/users')
    class UsersController {
      @Get('/:string/:regex{/:optional}/:number/:boolean/:any')
      getPost(
        @Param('number') numberParam: number,
        @Param('invalid') invalidParam: string,
        @Param('boolean') booleanParam: boolean,
        @Param('any') anyParam: unknown,
        @QueryParam('limit') limit: number,
        @HeaderParam('X-Api-Key', { required: true })
        apiKey: string,
        @QueryParams() queryRef?: ListUsersQueryParams,
        @HeaderParams() headerParams?: ListUsersHeaderParams,
      ) {
        return [numberParam, invalidParam, booleanParam, anyParam, limit, apiKey, queryRef, headerParams];
      }
    }

    @JsonController('/plain')
    class PlainController {
      @Get('/:string/:regex{/:optional}/:number/:boolean/:any')
      getPost() {
        return;
      }
    }

    document = await documentOf({ controllers: [UsersController, PlainController] });
  });

  const SHORT = '/users/{string}/{regex}/{number}/{boolean}/{any}';
  const LONG = '/users/{string}/{regex}/{optional}/{number}/{boolean}/{any}';

  it('parses path parameter from path strings', () => {
    const string = { in: 'path', required: true, schema: { type: 'string' } };
    expect(parametersOf(LONG.replace('/users', '/plain'))).toEqual(
      ['string', 'regex', 'optional', 'number', 'boolean', 'any'].map(name => ({ name, ...string })),
    );
    // The route without its optional group is a path of its own.
    expect(parametersOf(SHORT.replace('/users', '/plain'))).toEqual(
      ['string', 'regex', 'number', 'boolean', 'any'].map(name => ({ name, ...string })),
    );
  });

  it('supplements path parameter with @Param decorator', () => {
    expect(inLocation(LONG, 'path')).toEqual([
      { in: 'path', name: 'string', required: true, schema: { type: 'string' } },
      { in: 'path', name: 'regex', required: true, schema: { type: 'string' } },
      { in: 'path', name: 'optional', required: true, schema: { type: 'string' } },
      { in: 'path', name: 'number', required: true, schema: { type: 'number' } },
      { in: 'path', name: 'boolean', required: true, schema: { type: 'boolean' } },
      // The server parses a value of any as JSON.
      { in: 'path', name: 'any', required: true, content: { 'application/json': { schema: {} } } },
    ]);
  });

  it('ignores @Param if corresponding name is not found in path string', () => {
    expect(parametersOf(LONG).filter(parameter => parameter.name === 'invalid')).toEqual([]);
  });

  it('parses query param from @QueryParam decorator', () => {
    expect(inLocation(LONG, 'query')[0]).toEqual({
      in: 'query',
      name: 'limit',
      required: false,
      schema: { type: 'number' },
    });
  });

  it('parses query param ref from @QueryParams decorator', () => {
    expect(inLocation(LONG, 'query')).toEqual([
      // limit comes from @QueryParam
      { in: 'query', name: 'limit', required: false, schema: { type: 'number' } },
      { in: 'query', name: 'genderId', required: true, schema: { type: 'number' } },
      // @IsOptional() also accepts null.
      { in: 'query', name: 'isPretty', required: false, schema: { type: ['boolean', 'null'] } },
      { in: 'query', name: 'types', required: true, schema: { items: { type: 'string' }, type: 'array' } },
    ]);
  });

  it('parses header param from @HeaderParam decorator', () => {
    expect(inLocation(LONG, 'header')[0]).toEqual({
      in: 'header',
      name: 'X-Api-Key',
      required: true,
      schema: { type: 'string' },
    });
  });

  it('parses header param ref from @HeaderParams decorator', () => {
    // Each property of the class is a header, and this class has none.
    expect(inLocation(LONG, 'header')).toEqual([
      { in: 'header', name: 'X-Api-Key', required: true, schema: { type: 'string' } },
    ]);
  });

  it('should handle @HeaderParams with types without $ref', async () => {
    interface HeadersWithoutRef {
      [key: string]: string;
    }

    @JsonController('/test-no-ref')
    class NoRefController {
      @Get('/')
      testNoRef(@HeaderParams() headers: HeadersWithoutRef) {
        return headers;
      }
    }

    const operations = operationsById(await documentOf({ controllers: [NoRefController] }));
    expect(operations['NoRefController.testNoRef']?.parameters).toBeUndefined();
  });

  it('expands @HeaderParams with properties into individual headers', async () => {
    class ExpandableHeaders {
      @IsString()
      'X-Api-Key': string;

      @IsOptional()
      @IsString()
      'X-Request-ID': string;
    }

    @JsonController('/test-expand')
    class ExpandController {
      @Get('/')
      testExpand(@HeaderParams() headers: ExpandableHeaders) {
        return headers;
      }
    }

    const operations = operationsById(await documentOf({ controllers: [ExpandController] }));
    expect(operations['ExpandController.testExpand']?.parameters).toEqual([
      { in: 'header', name: 'X-Api-Key', required: true, schema: { type: 'string' } },
      { in: 'header', name: 'X-Request-ID', required: false, schema: { type: ['string', 'null'] } },
    ]);
  });
});
