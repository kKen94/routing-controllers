import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as api from '../../src/index';
import {
  BaseDriver,
  BodyParam,
  Controller,
  createExecutor,
  createServer,
  Get,
  getMetadataArgsStorage,
  HttpError,
  JsonController,
  NotFoundError,
  Param,
  Post,
  useContainer,
} from '../../src/index';
import type { Action, ActionMetadata, IocContainer, ParamMetadata } from '../../src/index';
import * as express from '../../src/express';
import * as koa from '../../src/koa';
import * as openapi from '../../src/openapi';

/**
 * Imports an entry in a fresh module registry where loading any of the given modules fails, so that the test shows
 * the entry does not load them.
 */
async function importWithout(entry: string, modules: string[]): Promise<Record<string, unknown>> {
  let loaded: Record<string, unknown> = {};
  try {
    await jest.isolateModulesAsync(async () => {
      for (const name of modules) {
        jest.doMock(name, () => {
          throw new Error(`The entry loaded ${name}.`);
        });
      }
      loaded = (await import(entry)) as Record<string, unknown>;
    });
  } finally {
    for (const name of modules) jest.dontMock(name);
  }
  return loaded;
}

const frameworks = ['express', 'koa', '@koa/router', '@koa/bodyparser'];
// path-to-regexp is also a dependency of both routers: only the root must do without it.
const openApiModules = ['path-to-regexp', '@kken94/class-validator/json-schema'];
const jsonSchemaEntry = '@kken94/class-validator/json-schema';

describe('package exports', () => {
  it('exports the API that every driver shares from the root, and no driver', () => {
    expect(Object.keys(api).sort()).toEqual([
      'AccessDeniedError',
      'ActionMetadata',
      'All',
      'AuthorizationCheckerNotDefinedError',
      'AuthorizationRequiredError',
      'Authorized',
      'BadRequestError',
      'BaseDriver',
      'Body',
      'BodyParam',
      'ContentType',
      'Controller',
      'ControllerMetadata',
      'CookieParam',
      'CookieParams',
      'Ctx',
      'CurrentUser',
      'CurrentUserCheckerNotDefinedError',
      'Delete',
      'ForbiddenError',
      'Get',
      'Head',
      'Header',
      'HeaderParam',
      'HeaderParams',
      'HttpCode',
      'HttpError',
      'Interceptor',
      'InterceptorMetadata',
      'InternalServerError',
      'JsonController',
      'Location',
      'MetadataArgsStorage',
      'Method',
      'MethodNotAllowedError',
      'Middleware',
      'MiddlewareMetadata',
      'NotAcceptableError',
      'NotFoundError',
      'OnNull',
      'OnUndefined',
      'Param',
      'ParamConfigurationError',
      'ParamDepthExceededError',
      'ParamMetadata',
      'ParamNormalizationError',
      'ParamRequiredError',
      'ParamSchemaError',
      'ParamValidationError',
      'ParameterParseJsonError',
      'Params',
      'Patch',
      'PayloadTooLargeError',
      'Post',
      'Put',
      'QueryParam',
      'QueryParams',
      'RawBody',
      'Redirect',
      'Render',
      'Req',
      'Res',
      'ResponseClassTransformOptions',
      'ResponseHandlerMetadata',
      'ResponseValidationError',
      'RoutePrefix',
      'Session',
      'SessionParam',
      'State',
      'UnauthorizedError',
      'UnprocessableEntityError',
      'UnsupportedMediaTypeError',
      'UploadedFile',
      'UploadedFiles',
      'UseAfter',
      'UseBefore',
      'UseInterceptor',
      'UseMetadata',
      'createExecutor',
      'createParamDecorator',
      'createServer',
      'getMetadataArgsStorage',
      'useContainer',
    ]);
  });

  it('documents every decorator of the root and OpenAPI entries in the tables of the guide', () => {
    const guide = readFileSync(join(__dirname, '..', '..', 'docs', 'decorators.md'), 'utf8');
    const tables = guide.split('\n').filter(line => line.startsWith('| `@'));
    const documented = tables.flatMap(line => [...line.split(' | ')[0]!.matchAll(/@(\w+)/g)].map(([, name]) => name));
    // A decorator is a function with a name in upper case, and no class.
    const decorators = Object.entries({ ...api, ...openapi })
      .filter(([name, value]) => /^[A-Z]/.test(name) && !/^class\b/.test(String(value)))
      .map(([name]) => name);

    expect(decorators).toContain('ResponseSchema');
    expect(documented.sort()).toEqual(decorators.sort());
  });

  it('documents every error class of the root entry in the tables of the guide', () => {
    const guide = readFileSync(join(__dirname, '..', '..', 'docs', 'errors.md'), 'utf8');
    const errorClasses = Object.entries(api)
      .filter(
        ([, value]) => typeof value === 'function' && (value as { prototype?: unknown }).prototype instanceof Error,
      )
      .map(([name]) => name);

    expect(errorClasses).toContain('ParamConfigurationError');
    expect(errorClasses.filter(name => !guide.includes(`\n| \`${name}\``))).toEqual([]);
  });

  it('no longer exports from the root what moved to the driver entries or became internal', () => {
    const moved = [
      'createExpressServer',
      'useExpressServer',
      'ExpressDriver',
      'createKoaServer',
      'useKoaServer',
      'KoaDriver',
      'getFromContainer',
      'importClassesFromDirectories',
      'InvalidParamError',
    ];
    expect(moved.filter(name => name in api)).toEqual([]);
  });

  it('exports each driver from an entry of its own', () => {
    expect(Object.keys(express).sort()).toEqual([
      'ExpressDriver',
      'createExpressRouter',
      'createExpressServer',
      'getResponseBody',
      'notFoundHandler',
      'useExpressServer',
    ]);
    expect(Object.keys(koa).sort()).toEqual(['KoaDriver', 'createKoaServer', 'useKoaServer']);
    expect([...Object.keys(express), ...Object.keys(koa)].filter(name => name in api)).toEqual([]);
  });

  it('exports the OpenAPI generation from an entry of its own', () => {
    expect(Object.keys(openapi).sort()).toEqual(['OpenAPI', 'ResponseSchema', 'routingControllersToSpec']);
    expect(Object.keys(openapi).filter(name => name in api)).toEqual([]);
  });

  it('loads the root entry without the frameworks and without what only the OpenAPI entry needs', async () => {
    const root = await importWithout('../../src/index', [...frameworks, ...openApiModules]);
    expect(root).toHaveProperty('createServer');
  });

  it('loads the Express entry without Koa', async () => {
    const entry = await importWithout('../../src/express', ['koa', '@koa/router', '@koa/bodyparser', jsonSchemaEntry]);
    expect(entry).toHaveProperty('createExpressServer');
  });

  it('loads the Koa entry without Express', async () => {
    const entry = await importWithout('../../src/koa', ['express', jsonSchemaEntry]);
    expect(entry).toHaveProperty('createKoaServer');
  });

  it('loads the OpenAPI entry without the frameworks', async () => {
    const entry = await importWithout('../../src/openapi', frameworks);
    expect(entry).toHaveProperty('routingControllersToSpec');
  });
});

describe('state shared by every copy of the library', () => {
  it('keeps the metadata of the decorators on the global object as plain data, under a key of its own', () => {
    const { controllers } = getMetadataArgsStorage();
    const shared: unknown = Reflect.get(globalThis, Symbol.for('@kken94/routing-controllers.metadata-args-storage.v2'));

    expect(Object.getPrototypeOf(shared)).toBe(Object.prototype);
    expect(shared).toMatchObject({ version: 2 });
    expect(Reflect.get(shared as object, 'controllers')).toBe(controllers);
  });

  it('shares the metadata, the container and the error classes with another copy, such as the other build', async () => {
    let other: typeof api | undefined;
    await jest.isolateModulesAsync(async () => {
      other = await import('../../src/index');
    });
    if (other === undefined) throw new Error('The other copy did not load.');
    expect(other.HttpError).not.toBe(HttpError);
    // Each copy reads the shared metadata with a storage of its own.
    expect(other.getMetadataArgsStorage()).not.toBe(getMetadataArgsStorage());
    expect(other.getMetadataArgsStorage().controllers).toBe(getMetadataArgsStorage().controllers);

    // An error of one copy is an error of the other, so that each copy answers it with its status.
    expect(new other.NotFoundError()).toBeInstanceOf(HttpError);
    expect(new other.NotFoundError()).toBeInstanceOf(NotFoundError);
    expect(new NotFoundError()).toBeInstanceOf(other.HttpError);
    expect(new other.BadRequestError()).not.toBeInstanceOf(NotFoundError);

    // A container set through one copy is the container of the other.
    const instances: unknown[] = [];
    const container: IocContainer = {
      get<T>(cls: new (...args: any[]) => T): T {
        const instance = new cls();
        instances.push(instance);
        return instance;
      },
    };
    try {
      useContainer(container);
      @Controller('/shared')
      class SharedController {
        @Get('/one')
        shared(): string {
          return 'shared';
        }
      }
      const driver = new MemoryDriver();
      other.createServer(driver, { controllers: [SharedController] });
      await driver.request('GET /shared/one');
      expect(instances).toEqual([expect.any(SharedController)]);
    } finally {
      useContainer(undefined);
    }
  });
});

/**
 * A driver for another framework, as an application can write one: it keeps the routes in a map, and records what
 * the library asks of it.
 */
class MemoryDriver extends BaseDriver {
  declare app: { calls: string[]; routes: Map<string, (action: Action) => Promise<unknown>> };
  readonly successes: unknown[] = [];
  readonly errors: unknown[] = [];

  constructor() {
    super();
    this.app = { calls: [], routes: new Map() };
  }

  initialize(): void {
    this.app.calls.push('initialize');
  }

  registerMiddleware(): void {
    this.app.calls.push('registerMiddleware');
  }

  registerAction(action: ActionMetadata, execute: (options: Action) => Promise<unknown>): void {
    const route = action.fullRouteWithPrefix(this.routePrefix);
    this.app.routes.set(`${action.type.toUpperCase()} ${String(route)}`, execute);
  }

  registerRoutes(): void {
    this.app.calls.push('registerRoutes');
  }

  getParamFromRequest(action: Action<{ params: Record<string, string> }>, param: ParamMetadata): unknown {
    return param.name === undefined ? undefined : action.request.params[param.name];
  }

  handleError(error: unknown): unknown {
    this.errors.push(error);
    return undefined;
  }

  handleSuccess(result: unknown): unknown {
    this.successes.push(result);
    return undefined;
  }

  /**
   * Runs the action of a route, as the framework would for a request.
   */
  async request(route: string, params: Record<string, string> = {}): Promise<void> {
    const execute = this.app.routes.get(route);
    if (execute === undefined) throw new Error(`No route ${route}.`);
    await execute({ request: { params }, response: {} });
  }
}

describe('a driver of the application', () => {
  @Controller('/items')
  class ItemController {
    @Get('/:id')
    one(@Param('id') id: number): unknown {
      if (id === 0) throw new NotFoundError('No item 0.');
      return { id };
    }
  }

  it('gets the listed controllers through createServer, which returns its application', async () => {
    const driver = new MemoryDriver();
    const app = createServer(driver, { controllers: [ItemController] });

    expect(app).toBe(driver.app);
    expect(app.calls).toEqual(['initialize', 'registerRoutes']);
    expect([...app.routes.keys()]).toEqual(['GET /items/:id']);

    // The library converts the parameter to the type of the action, whatever the framework.
    await driver.request('GET /items/:id', { id: '7' });
    expect(driver.successes).toEqual([{ id: 7 }]);

    await driver.request('GET /items/:id', { id: '0' });
    expect(driver.errors).toEqual([expect.any(NotFoundError)]);
  });

  it('runs the JSON actions that read the body, since a driver that cannot tell has no unread body', async () => {
    @JsonController('/notes')
    class NoteController {
      @Post('/:text')
      create(@BodyParam('text') text: string): unknown {
        return { text };
      }
    }
    const driver = new MemoryDriver();
    createServer(driver, { controllers: [NoteController] });

    await driver.request('POST /notes/:text', { text: 'hello' });
    expect(driver.errors).toEqual([]);
    expect(driver.successes).toEqual([{ text: 'hello' }]);
  });

  it('registers nothing when createExecutor gets no options', () => {
    const driver = new MemoryDriver();
    createExecutor(driver);
    expect(driver.app.calls).toEqual(['initialize', 'registerRoutes']);
    expect(driver.app.routes.size).toBe(0);
  });
});
