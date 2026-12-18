import { Get } from '../../src/decorators/get.decorator';
import { Interceptor } from '../../src/decorators/interceptor.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import { useContainer } from '../../src/index';
import type { Action, AnyClass, InterceptorInterface } from '../../src/index';
import type { ExpressMiddlewareInterface } from '../../src/express';
import type { KoaMiddlewareInterface } from '../../src/koa';
import { drivers } from '../utilities/drivers';
import { Listening, listen } from '../utilities/listen';

// The container gets the action of each request for every class it creates, middlewares included (idea of #1034), so
// that it can give one instance per request.

function defineClasses(driver: string): {
  controller: AnyClass;
  middleware: AnyClass;
  interceptor: AnyClass;
  before: AnyClass;
} {
  let middleware: AnyClass;
  let before: AnyClass;
  if (driver === 'express') {
    @Middleware({ type: 'before' })
    class GlobalExpressMiddleware implements ExpressMiddlewareInterface {
      use(_request: unknown, _response: unknown, next: () => void): void {
        next();
      }
    }
    class BeforeExpressMiddleware implements ExpressMiddlewareInterface {
      use(_request: unknown, _response: unknown, next: () => void): void {
        next();
      }
    }
    middleware = GlobalExpressMiddleware;
    before = BeforeExpressMiddleware;
  } else {
    @Middleware({ type: 'before' })
    class GlobalKoaMiddleware implements KoaMiddlewareInterface {
      use(_context: unknown, next: () => Promise<unknown>): Promise<unknown> {
        return next();
      }
    }
    class BeforeKoaMiddleware implements KoaMiddlewareInterface {
      use(_context: unknown, next: () => Promise<unknown>): Promise<unknown> {
        return next();
      }
    }
    middleware = GlobalKoaMiddleware;
    before = BeforeKoaMiddleware;
  }

  @Interceptor()
  class GlobalInterceptor implements InterceptorInterface {
    intercept(_action: Action, result: unknown): unknown {
      return result;
    }
  }

  @JsonController('/scoped')
  class ScopedController {
    @Get('/')
    @UseBefore(before)
    get(): unknown {
      return { ok: true };
    }
  }

  return { controller: ScopedController, middleware, interceptor: GlobalInterceptor, before };
}

describe.each(drivers)('the container on %s', (driver, create) => {
  let server: Listening;

  afterEach(async () => {
    useContainer(undefined);
    await server.close();
  });

  it('gets the action of the request for every class it creates', async () => {
    const classes = defineClasses(driver);
    const asked = new Map<AnyClass, (string | undefined)[]>();
    useContainer({
      get<T>(cls: new () => T, action?: Action): T {
        const ids = asked.get(cls) ?? [];
        const request = action?.request as { headers: Record<string, string | undefined> } | undefined;
        ids.push(request?.headers['x-request-id']);
        asked.set(cls, ids);
        return new cls();
      },
    });
    server = await listen(
      create({
        controllers: [classes.controller],
        middlewares: [classes.middleware],
        interceptors: [classes.interceptor],
      }),
    );

    for (const id of ['first', 'second']) {
      const response = await fetch(`${server.url}/scoped`, { headers: { 'x-request-id': id } });
      expect(await response.json()).toEqual({ ok: true });
    }

    for (const cls of [classes.middleware, classes.before, classes.controller, classes.interceptor]) {
      expect([cls.name, asked.get(cls)]).toEqual([cls.name, ['first', 'second']]);
    }
  });
});
