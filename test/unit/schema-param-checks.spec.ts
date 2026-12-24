import { IsString } from '@kken94/class-validator';
import {
  AnyClass,
  Body,
  Get,
  getMetadataArgsStorage,
  HeaderParams,
  JsonController,
  ParamConfigurationError,
  Post,
  QueryParam,
  Session,
  SessionParam,
  StandardSchemaV1,
} from '../../src';
import { createExpressServer } from '../../src/express';
import { anything } from '../utilities/schemas';

// The startup check of the schema option: a value that is no Standard Schema validator, and the options that a schema
// replaces, stop the server; the declared type of a parameter with a schema is not read.

/**
 * The messages of the problems that stop a server with these controllers from starting.
 */
function messagesOf(controllers: AnyClass[]): string[] {
  try {
    createExpressServer({ controllers });
    return [];
  } catch (error) {
    if (error instanceof ParamConfigurationError) return error.problems.map(problem => problem.message);
    throw error;
  }
}

class Filter {
  @IsString()
  tag: string;
}

describe('the startup check of the schema option', () => {
  beforeEach(() => {
    getMetadataArgsStorage().reset();
  });

  it.each([
    ['an object without ~standard', {}],
    ['a validator of another version', { '~standard': { version: 2, vendor: 'x', validate: () => ({ value: 1 }) } }],
    ['a validator without validate', { '~standard': { version: 1, vendor: 'x' } }],
    ['a ~standard property that is no object', { '~standard': 'v1' }],
    ['null', null],
    ['a class', Filter],
  ])('refuses %s', (_, schema) => {
    @JsonController('/items')
    class ItemController {
      @Get('/')
      list(@QueryParam('filter', { schema: schema as unknown as StandardSchemaV1 }) filter: unknown): unknown {
        return filter;
      }
    }

    expect(messagesOf([ItemController])).toEqual([
      'the schema option needs a Standard Schema validator: an object with a `~standard` property of version 1.',
    ]);
  });

  it('accepts a validator that is a function, as some libraries make them', () => {
    const validator = Object.assign(() => undefined, {
      '~standard': { version: 1, vendor: 'x', validate: (value: unknown) => ({ value }) },
    });

    @JsonController('/items')
    class ItemController {
      @Get('/')
      list(@QueryParam('filter', { schema: validator as StandardSchemaV1 }) filter: unknown): unknown {
        return filter;
      }
    }

    expect(messagesOf([ItemController])).toEqual([]);
  });

  it('refuses the options that the schema replaces', () => {
    @JsonController('/items')
    class ItemController {
      @Post('/')
      create(
        @Body({ schema: anything(), transform: { excludeExtraneousValues: true }, validate: true, type: Filter })
        filter: Filter,
      ): unknown {
        return filter;
      }

      @Get('/')
      list(@QueryParam('tags', { schema: anything(), isArray: true }) tags: string[]): unknown {
        return tags;
      }
    }

    expect(messagesOf([ItemController])).toEqual([
      'the schema option replaces the conversion and the validation of the parameter: remove `transform`, ' +
        '`validate`, `type`.',
      'the schema option replaces the conversion and the validation of the parameter: remove `isArray`.',
    ]);
  });

  it('reads no declared type, which a type inferred from a schema makes Object', () => {
    @JsonController('/items')
    class ItemController {
      @Get('/')
      list(
        @QueryParam('filter', { schema: anything() }) filter: { tag: string } | undefined,
        @QueryParam('tags', { schema: anything() }) tags: string[],
        @HeaderParams({ schema: anything() }) headers: Record<string, string>,
        @Session({ schema: anything() }) session: unknown,
        @SessionParam('user', { schema: anything() }) user: unknown,
      ): unknown {
        return { filter, tags, headers, session, user };
      }
    }

    expect(messagesOf([ItemController])).toEqual([]);
  });
});
