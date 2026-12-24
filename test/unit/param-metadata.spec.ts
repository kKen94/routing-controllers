import { Body, Get, getMetadataArgsStorage, JsonController, ParamMetadata, Post, QueryParam } from '../../src';
import { defined } from '../utilities/defined';
import { actionsOf } from '../utilities/metadata';
import { withoutReflectMetadata } from '../utilities/reflect-metadata';

describe('ParamMetadata', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  it('fills what the metadata args of a parameter leave out, as decorators written for earlier versions do', () => {
    @JsonController()
    class SearchController {
      @Get('/search')
      search(q: string): string {
        return q;
      }
    }
    // The args such a decorator pushes: no decorator label, no parse flag, no polyfill flag.
    getMetadataArgsStorage().params.push({
      type: 'query',
      object: SearchController.prototype,
      method: 'search',
      index: 0,
      name: 'q',
    });

    const [param] = defined(actionsOf(SearchController)[0], 'The action').params;

    expect(param).toBeInstanceOf(ParamMetadata);
    expect(param?.decorator).toBe('@query');
    expect(param?.parse).toBe(false);
    expect(param?.required).toBe(false);
    expect(param?.polyfillAtDecoration).toBe(true);
    expect(param?.conversion).toBe('scalar');
  });

  it('reads the value of a parameter whose type was not recorded as JSON when it asks for it, else as it is', () => {
    // The startup check stops a server with such parameters, and the generator of the OpenAPI document stops too: the
    // metadata still say how the value is read.
    const controller = withoutReflectMetadata(() => {
      @JsonController()
      class FilterController {
        @Get('/filter')
        filter(@QueryParam('filter', { parse: true }) parsed: unknown, @QueryParam('raw') raw: unknown): unknown[] {
          return [parsed, raw];
        }
      }
      return FilterController;
    });

    const params = defined(actionsOf(controller)[0], 'The action').params;

    expect(params.map(param => [param.targetType, param.targetName, param.conversion])).toEqual([
      [undefined, '', 'json'],
      [undefined, '', 'none'],
    ]);
  });

  it('has the options of the validation for a class alone, unless the parameter or the server turns it off', () => {
    class Search {
      text!: string;
    }

    @JsonController()
    class SearchController {
      @Post('/search')
      search(
        @Body() search: Search,
        @Body({ validate: false }) unchecked: Search,
        @QueryParam('page') page: number,
      ): unknown[] {
        return [search, unchecked, page];
      }
    }

    const validated = (validation?: boolean): boolean[] =>
      defined(actionsOf(SearchController, { validation })[0], 'The action').params.map(
        param => param.validatorOptions !== undefined,
      );
    expect(validated()).toEqual([true, false, false]);
    expect(validated(false)).toEqual([false, false, false]);
  });
});
