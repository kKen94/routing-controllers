import { IsInt, IsString } from '@kken94/class-validator';
import {
  All,
  Body,
  createParamDecorator,
  CurrentUser,
  Get,
  getMetadataArgsStorage,
  HeaderParam,
  JsonController,
  Param,
  ParamConfigurationError,
  Post,
  QueryParam,
  QueryParams,
  Session,
  State,
  type AnyClass,
} from '../../src';
import { createExpressServer } from '../../src/express';
import { routingControllersToSpec, type OpenApiDocument } from '../../src/openapi';
import { defined } from '../utilities/defined';
import { documentOf, operationsById } from '../utilities/openapi';
import { hideReflectMetadata, recordParamTypes, withoutReflectMetadata } from '../utilities/reflect-metadata';
import { standardSchema } from '../utilities/schemas';

// A parameter whose type is unknown would be described with an empty schema, and its class left out of the document:
// the generator stops instead, with the error that stops the server.

/**
 * The error that a function throws because of the parameters of the controllers.
 */
function configurationErrorOf(run: () => unknown): ParamConfigurationError {
  let thrown: unknown;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(ParamConfigurationError);
  return thrown as ParamConfigurationError;
}

/**
 * Checks that the generator stops with the error of the server, and returns it.
 */
function errorOfBoth(controllers: AnyClass[]): ParamConfigurationError {
  const error = configurationErrorOf(() => routingControllersToSpec({ controllers }));
  expect(error.message).toBe(configurationErrorOf(() => createExpressServer({ controllers })).message);
  return error;
}

class NoteDto {
  @IsString()
  text: string;
}

describe('the document of parameters whose type is unknown', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  it('stops when reflect-metadata is not loaded, with every parameter in one error', () => {
    withoutReflectMetadata(() => {
      @JsonController('/notes')
      class NoteController {
        // Two paths, whose operations share the parameters.
        @Get('{/:id}')
        read(@Param('id') id: number, @QueryParam('lang') lang: string): string {
          return `${String(id)} ${lang}`;
        }

        @Post('/')
        create(@Body() body: NoteDto): NoteDto {
          return body;
        }
      }

      @JsonController('/tags')
      class TagController {
        @Get('/')
        list(@HeaderParam('x-page') page: number): number {
          return page;
        }
      }

      const error = errorOfBoth([NoteController, TagController]);

      expect(error.problems.map(({ className, method, index }) => [className, method, index])).toEqual([
        ['NoteController', 'read', 0],
        ['NoteController', 'read', 1],
        ['NoteController', 'create', 0],
        ['TagController', 'list', 0],
      ]);
      expect(error.message).toContain('reflect-metadata is not loaded, so the type of the parameter is unknown');
    });
  });

  it('stops when reflect-metadata was loaded after the controllers', () => {
    const LateController = withoutReflectMetadata(() => {
      @JsonController('/late')
      class LateController {
        @Post('/')
        create(@Body() body: NoteDto): NoteDto {
          return body;
        }
      }
      return LateController;
    });

    expect(errorOfBoth([LateController]).message).toContain('was loaded after the module of LateController');
  });

  it('stops when the compiler emitted no decorator metadata', () => {
    @JsonController('/plain')
    class PlainController {
      @Post('/')
      create(@Body() body: NoteDto): NoteDto {
        return body;
      }
    }
    recordParamTypes(PlainController.prototype, 'create');

    expect(errorOfBoth([PlainController]).message).toContain('the compiler emitted no decorator metadata');
  });

  it.each([
    ['no type, as in a circular import', undefined, 'TypeScript recorded no type for the parameter'],
    ['Function, as for a type-only import', Function, 'its type was recorded as Function'],
  ])('stops when the recorded type is %s', (_case, type, message) => {
    @JsonController('/recorded')
    class RecordedController {
      @Post('/')
      create(@Body() body: NoteDto): NoteDto {
        return body;
      }
    }
    recordParamTypes(RecordedController.prototype, 'create', [type]);

    expect(errorOfBoth([RecordedController]).message).toContain(message);
  });

  it('stops when the properties of a class read from strings have no types', () => {
    const restore = hideReflectMetadata();
    class ListQuery {
      @IsInt()
      page: number;
    }
    restore();

    @JsonController('/lists')
    class ListController {
      @Get('/')
      list(@QueryParams() query: ListQuery): number {
        return query.page;
      }

      @Get('/again')
      again(@QueryParams() query: ListQuery): number {
        return query.page;
      }
    }

    // The problem is that of the class: it is reported once.
    const error = errorOfBoth([ListController]);
    expect(error.problems).toHaveLength(1);
    expect(error.message).toContain('no types were recorded for the properties of ListQuery');
  });

  it('describes the parameters whose type is given, and those that have none to describe', async () => {
    const Custom = (): ParameterDecorator => createParamDecorator({ value: () => 1 }) as ParameterDecorator;
    const [GivenController] = withoutReflectMetadata(() => {
      @JsonController('/given')
      class GivenController {
        @Post('/')
        create(
          @Body({ type: NoteDto }) body: NoteDto,
          // The schema says what the value is.
          @QueryParam('tag', { schema: standardSchema(value => ({ value })) }) tag: unknown,
          @CurrentUser() user: unknown,
          @Session() session: unknown,
          @State() state: unknown,
          @Custom() custom: unknown,
        ): unknown {
          return [body, tag, user, session, state, custom];
        }

        // The document leaves these out, so their parameters too.
        @All('/any')
        any(@QueryParam('page') page: number): number {
          return page;
        }

        @Get(/\/pattern/)
        pattern(@QueryParam('page') page: number): number {
          return page;
        }
      }
      return [GivenController];
    });

    const document: OpenApiDocument = await documentOf({ controllers: [defined(GivenController)] });

    expect(Object.keys(operationsById(document))).toEqual(['GivenController.create']);
    expect(document.components?.schemas).toHaveProperty('NoteDto');
  });

  it('describes a parameter declared as an array as a list of its type, with and without the isArray option', async () => {
    @JsonController('/lists')
    class ListController {
      @Get('/')
      list(
        @QueryParam('ids', { type: Number }) ids: number[],
        @QueryParam('sizes', { type: Number, isArray: true }) sizes: unknown,
        @QueryParam('filters', { type: Object }) filters: object[],
        @QueryParam('tags') tags: string[],
        // A number is no JSON to parse, whatever the option says.
        @QueryParam('page', { type: Number, parse: true }) page: number,
      ): unknown {
        return [ids, sizes, filters, tags, page];
      }
    }

    const operation = operationsById(await documentOf({ controllers: [ListController] }))['ListController.list'];

    expect(operation?.parameters).toEqual([
      { name: 'ids', in: 'query', required: false, schema: { type: 'array', items: { type: 'number' } } },
      { name: 'sizes', in: 'query', required: false, schema: { type: 'array', items: { type: 'number' } } },
      // The value of type Object is a JSON text.
      { name: 'filters', in: 'query', required: false, content: { 'application/json': { schema: { type: 'array' } } } },
      { name: 'tags', in: 'query', required: false, schema: { type: 'array' } },
      { name: 'page', in: 'query', required: false, schema: { type: 'number' } },
    ]);
  });

  it('describes a type recorded as Object with an open schema, as that of an interface', async () => {
    @JsonController('/open')
    class OpenController {
      @Post('/')
      create(@Body() body: Record<string, string>, @QueryParam('filter') filter: unknown): unknown {
        return [body, filter];
      }
    }

    const operation = operationsById(await documentOf({ controllers: [OpenController] }))['OpenController.create'];

    expect(operation?.requestBody).toEqual({ content: { 'application/json': { schema: {} } }, required: false });
    expect(operation?.parameters).toEqual([
      { name: 'filter', in: 'query', required: false, content: { 'application/json': { schema: {} } } },
    ]);
  });
});
