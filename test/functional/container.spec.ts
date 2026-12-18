import {
  Action,
  AnyClass,
  Get,
  Interceptor,
  InterceptorInterface,
  IocContainer,
  JsonController,
  Middleware,
  UseBefore,
  useContainer,
  UseInterceptor,
} from '../../src/index';
import { createExpressServer, ExpressMiddlewareInterface } from '../../src/express';
import { Listening, listen } from '../utilities/listen';
import { SERVER_ERROR } from '../utilities/problems';

// A service that only a container can give: the classes below receive it in their constructor, so that a class
// created by the library itself, without arguments, fails visibly.
class GreetingService {
  greet(name: string): string {
    return `hello ${name}`;
  }
}

/**
 * A container in the style of TypeDI: one instance per class, built with the services its constructor needs. It
 * records the classes it is asked for, and the action they are asked for.
 */
class TestContainer implements IocContainer {
  readonly requests: { cls: AnyClass; action: Action | undefined }[] = [];
  private readonly instances = new Map<AnyClass, unknown>();
  private readonly factories: Map<AnyClass, () => unknown>;

  constructor(factories: Map<AnyClass, () => unknown>) {
    this.factories = factories;
  }

  get<T>(cls: new (...args: any[]) => T, action?: Action): T | undefined {
    this.requests.push({ cls, action });
    const factory = this.factories.get(cls);
    if (factory === undefined) return undefined;
    if (!this.instances.has(cls)) this.instances.set(cls, factory());
    return this.instances.get(cls) as T;
  }
}

describe('useContainer', () => {
  let server: Listening | undefined;

  afterEach(async () => {
    useContainer(undefined);
    await server?.close();
    server = undefined;
  });

  async function start(
    controllers: AnyClass[],
    options: { middlewares?: AnyClass[]; interceptors?: AnyClass[] } = {},
  ): Promise<void> {
    server = await listen(createExpressServer({ controllers, ...options }));
  }

  /**
   * Sends a GET request to the server of the test.
   */
  function get(path: string, headers?: Record<string, string>): Promise<Response> {
    if (server === undefined) throw new Error('The test starts its server first.');
    return fetch(`${server.url}${path}`, { headers });
  }

  it('creates controllers, middlewares and interceptors through the container, with constructor injection', async () => {
    const greeting = new GreetingService();

    @Middleware({ type: 'before' })
    class GlobalMiddleware implements ExpressMiddlewareInterface {
      private readonly service: GreetingService;

      constructor(service: GreetingService) {
        this.service = service;
      }

      use(request: any, response: any, next: (error?: unknown) => void): void {
        response.setHeader('x-global', this.service.greet('global'));
        next();
      }
    }

    class ActionMiddleware implements ExpressMiddlewareInterface {
      private readonly service: GreetingService;

      constructor(service: GreetingService) {
        this.service = service;
      }

      use(request: any, response: any, next: (error?: unknown) => void): void {
        response.setHeader('x-action', this.service.greet('action'));
        next();
      }
    }

    @Interceptor()
    class GlobalInterceptor implements InterceptorInterface {
      private readonly service: GreetingService;

      constructor(service: GreetingService) {
        this.service = service;
      }

      intercept(action: Action, result: any): any {
        return { ...result, global: this.service.greet('interceptor') };
      }
    }

    class ActionInterceptor implements InterceptorInterface {
      private readonly service: GreetingService;

      constructor(service: GreetingService) {
        this.service = service;
      }

      intercept(action: Action, result: any): any {
        return { ...result, local: this.service.greet('local') };
      }
    }

    @JsonController()
    class GreetingController {
      private readonly service: GreetingService;

      constructor(service: GreetingService) {
        this.service = service;
      }

      @Get('/greet')
      @UseBefore(ActionMiddleware)
      @UseInterceptor(ActionInterceptor)
      greet(): { message: string } {
        return { message: this.service.greet('controller') };
      }
    }

    const container = new TestContainer(
      new Map<AnyClass, () => unknown>([
        [GreetingController, () => new GreetingController(greeting)],
        [GlobalMiddleware, () => new GlobalMiddleware(greeting)],
        [ActionMiddleware, () => new ActionMiddleware(greeting)],
        [GlobalInterceptor, () => new GlobalInterceptor(greeting)],
        [ActionInterceptor, () => new ActionInterceptor(greeting)],
      ]),
    );
    useContainer(container);
    await start([GreetingController], { middlewares: [GlobalMiddleware], interceptors: [GlobalInterceptor] });

    const response = await get('/greet');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      message: 'hello controller',
      global: 'hello interceptor',
      local: 'hello local',
    });
    expect(response.headers.get('x-global')).toBe('hello global');
    expect(response.headers.get('x-action')).toBe('hello action');
  });

  it('asks the container for the controller with the action of each request, so that it can scope instances', async () => {
    @JsonController()
    class RequestController {
      private readonly requestId: string;

      constructor(requestId: string) {
        this.requestId = requestId;
      }

      @Get('/request-id')
      requestIdOf(): { id: string } {
        return { id: this.requestId };
      }
    }

    const requests: (Action | undefined)[] = [];
    useContainer({
      get<T>(cls: new (...args: any[]) => T, action?: Action): T | undefined {
        requests.push(action);
        if ((cls as unknown) !== RequestController) return undefined;
        const request = action?.request as { headers: Record<string, string | undefined> } | undefined;
        return new RequestController(request?.headers['x-request-id'] ?? '') as unknown as T;
      },
    });
    await start([RequestController]);

    const first = await get('/request-id', { 'x-request-id': 'first' });
    const second = await get('/request-id', { 'x-request-id': 'second' });

    expect(await first.json()).toEqual({ id: 'first' });
    expect(await second.json()).toEqual({ id: 'second' });
    expect(requests).toHaveLength(2);
    const request = requests[1]?.request as { headers: Record<string, string | undefined> } | undefined;
    expect(request?.headers['x-request-id']).toBe('second');
  });

  it('creates the instance itself, once, when the container returns undefined or null', async () => {
    let created = 0;

    @JsonController()
    class PlainController {
      constructor() {
        created++;
      }

      @Get('/plain')
      plain(): { ok: boolean } {
        return { ok: true };
      }
    }

    const answers: unknown[] = [undefined, null];
    useContainer({ get: () => answers.shift() as undefined });
    await start([PlainController]);

    expect(await (await get('/plain')).json()).toEqual({ ok: true });
    expect(await (await get('/plain')).json()).toEqual({ ok: true });
    expect(created).toBe(1);
  });

  it('fails the request when the container throws, unless fallbackOnErrors is set', async () => {
    @JsonController()
    class ThrowingController {
      @Get('/throwing')
      throwing(): { ok: boolean } {
        return { ok: true };
      }
    }

    const throwing: IocContainer = {
      get() {
        throw new Error('not a provider');
      },
    };
    useContainer(throwing);
    await start([ThrowingController]);

    const failure = await get('/throwing');
    expect(failure.status).toBe(500);
    expect(await failure.json()).toEqual(SERVER_ERROR);

    useContainer(throwing, { fallbackOnErrors: true });
    expect(await (await get('/throwing')).json()).toEqual({ ok: true });
  });

  it('goes back to its own instances after useContainer(undefined)', async () => {
    @JsonController()
    class ResetController {
      private readonly label: string;

      constructor(label: string = 'own') {
        this.label = label;
      }

      @Get('/reset')
      reset(): { label: string } {
        return { label: this.label };
      }
    }

    useContainer({ get: <T>() => new ResetController('container') as unknown as T });
    await start([ResetController]);
    expect(await (await get('/reset')).json()).toEqual({ label: 'container' });

    useContainer(undefined);
    expect(await (await get('/reset')).json()).toEqual({ label: 'own' });
  });
});
