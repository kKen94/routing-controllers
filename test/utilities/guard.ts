import { Middleware } from '../../src/decorators/middleware.decorator';
import type { AnyClass } from '../../src/index';
import type { ExpressMiddlewareInterface } from '../../src/express';
import type { KoaMiddlewareInterface } from '../../src/koa';

/**
 * The headers of a request that the guard lets through.
 */
export const TOKEN: Record<string, string> = { 'x-token': 'secret' };

/**
 * A global middleware of the given driver that answers 401 to the requests without the token, as an authentication
 * middleware does.
 */
export function guardMiddleware(driver: string): AnyClass {
  if (driver === 'express') {
    @Middleware({ type: 'before' })
    class ExpressGuard implements ExpressMiddlewareInterface {
      use(
        request: { headers: Record<string, unknown> },
        response: { status(code: number): { json(body: unknown): void } },
        next: () => void,
      ): void {
        if (request.headers['x-token'] === TOKEN['x-token']) next();
        else response.status(401).json({ denied: true });
      }
    }
    return ExpressGuard;
  }
  @Middleware({ type: 'before' })
  class KoaGuard implements KoaMiddlewareInterface {
    use(context: { headers: Record<string, unknown>; status: number; body: unknown }, next: () => Promise<unknown>) {
      if (context.headers['x-token'] === TOKEN['x-token']) return next();
      context.status = 401;
      context.body = { denied: true };
      return Promise.resolve();
    }
  }
  return KoaGuard;
}
