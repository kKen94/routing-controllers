import * as api from '../../src/index';
import {
  Controller,
  Get,
  getMetadataArgsStorage,
  HttpError,
  JsonController,
  MetadataArgsStorage,
  NotFoundError,
  useContainer,
} from '../../src/index';
import type { ActionMetadataArgs, ControllerMetadataArgs } from '../../src/index';
import { getFromContainer } from '../../src/container/container';
import type { SharedMetadataArgs } from '../../src/metadata-builder/shared-metadata-args';
import { drivers } from '../utilities/drivers';
import { listen } from '../utilities/listen';
import { actionsOf } from '../utilities/metadata';

// The state that routing-controllers shares with its other copies in one process, such as its ESM and its CommonJS
// build or a second install, as the guide documents it: plain data under registered symbols of the global object,
// which each copy reads and changes with code of its own.
const KEY = Symbol.for('@kken94/routing-controllers.metadata-args-storage.v2');
const CONTAINER_KEY = Symbol.for('@kken94/routing-controllers.container.v1');

/** The arrays of the shared metadata, one per kind of decorator. */
const FIELDS = [
  'controllers',
  'routePrefixes',
  'middlewares',
  'interceptors',
  'uses',
  'useInterceptors',
  'actions',
  'params',
  'responseHandlers',
  'openApis',
] as const;

type Api = typeof api;

/** The shared metadata, which the first read through a storage creates when no copy has created it yet. */
function sharedData(): SharedMetadataArgs {
  expect(getMetadataArgsStorage().controllers).toBeInstanceOf(Array);
  return Reflect.get(globalThis, KEY) as SharedMetadataArgs;
}

/** The metadata of version 2 with nothing in it, as a copy that found no metadata would create it. */
function emptyData(): Record<string, unknown> {
  return { version: 2, ...Object.fromEntries(FIELDS.map(field => [field, []])) };
}

/** Loads another copy of the library, with modules of its own, as a second build or a second install would be. */
async function loadCopy(): Promise<Api> {
  let copy: Api | undefined;
  await jest.isolateModulesAsync(async () => {
    copy = await import('../../src/index');
  });
  if (copy === undefined) throw new Error('The copy did not load.');
  return copy;
}

/** Runs a function with another value under a key of the global object, as if another copy had left it there. */
function withGlobalValue(key: symbol, value: unknown, run: () => void): void {
  const original: unknown = Reflect.get(globalThis, key);
  Reflect.set(globalThis, key, value);
  try {
    run();
  } finally {
    Reflect.set(globalThis, key, original);
  }
}

function targetsOf(entries: readonly { target: unknown }[]): unknown[] {
  return entries.map(entry => entry.target);
}

describe('metadata shared by every copy', () => {
  it('is a plain object of version 2 on the global object, with an array for each kind of decorator', () => {
    const data = sharedData();

    expect(Object.getPrototypeOf(data)).toBe(Object.prototype);
    expect(data).not.toBe(getMetadataArgsStorage());
    expect(data.version).toBe(2);
    for (const field of FIELDS) expect(data[field]).toBeInstanceOf(Array);
  });

  it('holds what the decorators declared as plain objects, in the arrays that the storage gives', () => {
    @JsonController('/plain')
    class PlainController {
      @Get('/')
      list(): string[] {
        return [];
      }
    }

    const data = sharedData();
    const controller = data.controllers.find(entry => entry.target === PlainController);
    const action = data.actions.find(entry => entry.target === PlainController);
    expect(controller).toEqual({ type: 'json', target: PlainController, route: '/plain', options: undefined });
    expect(action).toMatchObject({ type: 'get', target: PlainController, method: 'list', route: '/' });
    expect([controller, action].map(entry => Object.getPrototypeOf(entry) as unknown)).toEqual([
      Object.prototype,
      Object.prototype,
    ]);
    for (const field of FIELDS) expect(getMetadataArgsStorage()[field]).toBe(data[field]);
  });

  it('gives each copy a storage of its own, over the same metadata', async () => {
    const copy = await loadCopy();

    expect(copy.getMetadataArgsStorage()).not.toBe(getMetadataArgsStorage());
    for (const field of FIELDS) expect(copy.getMetadataArgsStorage()[field]).toBe(getMetadataArgsStorage()[field]);

    @copy.Controller('/copied')
    class CopiedController {}
    @Controller('/own')
    class OwnController {}
    expect(
      targetsOf(getMetadataArgsStorage().filterControllerMetadatasForClasses([CopiedController, OwnController])),
    ).toEqual([CopiedController, OwnController]);
    expect(
      targetsOf(copy.getMetadataArgsStorage().filterControllerMetadatasForClasses([OwnController, CopiedController])),
    ).toEqual([OwnController, CopiedController]);
  });

  it('gives the controllers of a copy what the decorators of another one declared on their base class', async () => {
    const copy = await loadCopy();

    @copy.RoutePrefix('/copied')
    abstract class CopiedBase {}
    @Controller('/own')
    class OwnController extends CopiedBase {
      @Get('/list')
      list(): string[] {
        return [];
      }
    }

    expect(actionsOf(OwnController).map(action => action.fullRoute)).toEqual(['/copied/own/list']);
  });

  it('reads the same metadata through any instance of the storage class', () => {
    @Controller('/viewed')
    class ViewedController {}

    const view = new MetadataArgsStorage();
    expect(view).not.toBe(getMetadataArgsStorage());
    expect(view.controllers).toBe(getMetadataArgsStorage().controllers);
    expect(targetsOf(view.filterControllerMetadatasForClasses([ViewedController]))).toEqual([ViewedController]);
  });

  it('empties the arrays in place on reset(), so that every copy sees them empty', async () => {
    const copy = await loadCopy();
    @Controller('/reset')
    class ResetController {
      @Get('/')
      list(): string[] {
        return [];
      }
    }
    const data = sharedData();
    const arrays = FIELDS.map(field => data[field]);
    expect(data.controllers.length).toBeGreaterThan(0);

    copy.getMetadataArgsStorage().reset();

    expect(sharedData()).toBe(data);
    FIELDS.forEach((field, index) => {
      expect(data[field]).toBe(arrays[index]);
      expect(data[field]).toEqual([]);
    });
    expect(getMetadataArgsStorage().filterActionsWithTarget(ResetController)).toEqual([]);
  });

  it('is read at each access, so that every copy works on the metadata the global object holds', () => {
    let elsewhere: unknown;
    withGlobalValue(KEY, undefined, () => {
      @Controller('/elsewhere')
      class ElsewhereController {}
      elsewhere = ElsewhereController;
      expect(targetsOf(getMetadataArgsStorage().controllers)).toEqual([ElsewhereController]);
    });

    // The controller went to the metadata that replaced the shared metadata for a while.
    expect(targetsOf(sharedData().controllers)).not.toContain(elsewhere);
  });

  it('uses the metadata that a copy loaded before it left, and adds to it', async () => {
    class LeftController {
      list(): string[] {
        return [];
      }
    }
    const controller: ControllerMetadataArgs = { type: 'json', target: LeftController, route: '/left' };
    const action: ActionMetadataArgs = { type: 'get', target: LeftController, method: 'list', route: '/' };
    const older = { ...emptyData(), controllers: [controller], actions: [action] };

    const copy = await loadCopy();
    withGlobalValue(KEY, older, () => {
      expect(getMetadataArgsStorage().filterControllerMetadatasForClasses([LeftController])).toEqual([controller]);
      expect(copy.getMetadataArgsStorage().filterActionsWithTarget(LeftController)).toEqual([action]);

      @copy.JsonController('/added')
      class AddedController {}

      expect(Reflect.get(globalThis, KEY)).toBe(older);
      expect(targetsOf(older.controllers)).toEqual([LeftController, AddedController]);
      expect(targetsOf(getMetadataArgsStorage().controllers)).toEqual([LeftController, AddedController]);
    });
  });

  it('leaves alone the fields that a later release added and that it does not know', () => {
    const later = { ...emptyData(), laterField: { kept: true } };

    withGlobalValue(KEY, later, () => {
      @Controller('/later')
      class LaterController {}

      expect(targetsOf(getMetadataArgsStorage().controllers)).toEqual([LaterController]);
      getMetadataArgsStorage().reset();
      expect(later.laterField).toEqual({ kept: true });
    });
  });

  it.each([
    ['another version', () => ({ ...emptyData(), version: 1 })],
    ['a missing array', () => ({ ...emptyData(), openApis: undefined })],
    ['a field that is not an array', () => ({ ...emptyData(), params: new Set() })],
    ['a value that is not an object', () => 'metadata'],
  ])('refuses metadata with %s, and leaves it in place', (_label, value) => {
    const found = value();

    withGlobalValue(KEY, found, () => {
      expect(() => getMetadataArgsStorage().controllers).toThrow(
        new TypeError(
          `The global object holds a value under ${String(KEY)} that this copy of routing-controllers cannot read: ` +
            'load copies of one major version only.',
        ),
      );
      expect(() => {
        @Controller('/refused')
        class RefusedController {}
        return RefusedController;
      }).toThrow(TypeError);
      expect(Reflect.get(globalThis, KEY)).toBe(found);
    });
  });
});

describe('container state shared by every copy', () => {
  afterEach(() => useContainer(undefined));

  it('is a plain object on the global object, which holds the container that any copy set', async () => {
    const copy = await loadCopy();
    const container = { get: (): undefined => undefined };

    copy.useContainer(container, { fallbackOnErrors: true });

    const state: unknown = Reflect.get(globalThis, CONTAINER_KEY);
    expect(Object.getPrototypeOf(state)).toBe(Object.prototype);
    expect(state).toMatchObject({ container, options: { fallbackOnErrors: true }, instances: expect.any(Map) });
  });

  it('uses the state that a copy loaded before it left, and adds to it', () => {
    class Service {}
    const service = new Service();
    const older = { container: undefined, options: {}, instances: new Map<unknown, unknown>([[Service, service]]) };

    withGlobalValue(CONTAINER_KEY, older, () => {
      class Other {}
      expect(getFromContainer(Service)).toBe(service);
      const other = getFromContainer(Other);
      expect(older.instances.get(Other)).toBe(other);
    });
  });

  it.each([
    ['instances that are not a map', () => ({ container: undefined, options: {}, instances: [] })],
    ['missing options', () => ({ container: undefined, instances: new Map() })],
    ['options that are not an object', () => ({ container: undefined, options: null, instances: new Map() })],
    ['a container that is not an object', () => ({ container: 'typedi', options: {}, instances: new Map() })],
    ['a container that is null', () => ({ container: null, options: {}, instances: new Map() })],
    ['a value that is not an object', () => 1],
  ])('refuses a state with %s, and leaves it in place', (_label, value) => {
    const found = value();

    withGlobalValue(CONTAINER_KEY, found, () => {
      expect(() => useContainer(undefined)).toThrow(
        new TypeError(
          `The global object holds a value under ${String(CONTAINER_KEY)} that this copy of routing-controllers ` +
            'cannot read: load copies of one major version only.',
        ),
      );
      expect(Reflect.get(globalThis, CONTAINER_KEY)).toBe(found);
    });
  });

  it('takes a container that is a class with a static get, such as the Container of TypeDI', () => {
    class Container {
      static get(): undefined {
        return undefined;
      }
    }
    const state = { container: Container, options: {}, instances: new Map() };

    withGlobalValue(CONTAINER_KEY, state, () => {
      class Created {}
      expect(getFromContainer(Created)).toBeInstanceOf(Created);
      expect(state.instances.has(Created)).toBe(true);
    });
  });
});

describe.each(drivers)('error classes shared by every copy on %s', (_driver, create) => {
  it('keep the marks of 1.x, so that the error of a dependency that still uses it keeps its status', async () => {
    // A class of its own, as the HttpError of a copy of 1.x is, whose prototype carries the mark.
    class HttpErrorOf1 extends Error {
      readonly httpCode = 418;
    }
    Object.defineProperty(HttpErrorOf1.prototype, Symbol.for('@kken94/routing-controllers.http-error.v1'), {
      value: true,
    });
    expect(new HttpErrorOf1()).toBeInstanceOf(HttpError);
    expect(new HttpErrorOf1()).not.toBeInstanceOf(NotFoundError);

    @JsonController()
    class TeapotController {
      @Get('/teapot')
      brew(): string {
        throw new HttpErrorOf1('No coffee here');
      }
    }
    const server = await listen(create({ controllers: [TeapotController] }));
    try {
      const response = await fetch(`${server.url}/teapot`);
      expect(response.status).toBe(418);
      expect(await response.json()).toMatchObject({ status: 418, detail: 'No coffee here' });
    } finally {
      await server.close();
    }
  });
});
