import { Get, getMetadataArgsStorage, JsonController, ParamMetadata, QueryParam } from '../../src';
import type { AnyClass } from '../../src';
import { defined } from '../utilities/defined';
import { actionsOf } from '../utilities/metadata';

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
    // A module compiled without decorator metadata: the helpers that TypeScript emits record nothing without
    // reflect-metadata. The startup check stops a server with such parameters; the OpenAPI document still reads them.
    const reflect = Reflect as unknown as Record<string, unknown>;
    const { decorate, metadata } = reflect;
    delete reflect.decorate;
    delete reflect.metadata;
    let controller: AnyClass;
    try {
      @JsonController()
      class FilterController {
        @Get('/filter')
        filter(@QueryParam('filter', { parse: true }) parsed: unknown, @QueryParam('raw') raw: unknown): unknown[] {
          return [parsed, raw];
        }
      }
      controller = FilterController;
    } finally {
      Object.assign(reflect, { decorate, metadata });
    }

    const params = defined(actionsOf(controller)[0], 'The action').params;

    expect(params.map(param => [param.targetType, param.conversion])).toEqual([
      [undefined, 'json'],
      [undefined, 'none'],
    ]);
  });
});
