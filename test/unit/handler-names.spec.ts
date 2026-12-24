import type { NextFunction, Request, Response } from 'express';
import type { Context, Next } from 'koa';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { State } from '../../src/decorators/state.decorator';
import { UseAfter } from '../../src/decorators/use-after.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import { createExpressServer, notFoundHandler } from '../../src/express';
import { createKoaServer } from '../../src/koa';
import { serve } from '../utilities/listen';

// The functions that the library gives to Express and to Koa have the name of the middleware that they run, or one of
// the library: a debugger, a tracing tool and the stack of an error show it.

/**
 * The names of the functions on the stack, as the engine knows them: the stacks of Jest take them from the source maps.
 */
function callers(): unknown {
  // eslint-disable-next-line @typescript-eslint/unbound-method -- it is put back as it was, and never called here.
  const { prepareStackTrace } = Error;
  try {
    Error.prepareStackTrace = (_error, sites) => sites.map(site => site.getFunctionName());
    return new Error('The callers.').stack;
  } finally {
    Error.prepareStackTrace = prepareStackTrace;
  }
}

interface Layer {
  readonly name: string;
  readonly route?: { readonly stack: readonly Layer[] };
}

describe('the names of the handlers on Express', () => {
  @Middleware({ type: 'before' })
  class AuditMiddleware {
    use(_request: Request, _response: Response, next: NextFunction): void {
      next();
    }
  }

  class TenantMiddleware {
    use(_request: Request, _response: Response, next: NextFunction): void {
      next();
    }
  }

  class ReportErrorMiddleware {
    error(error: unknown, _request: Request, _response: Response, next: NextFunction): void {
      next(error);
    }
  }

  function countRequests(_request: Request, _response: Response, next: NextFunction): void {
    next();
  }

  @JsonController('/items')
  class ItemController {
    @Get('/')
    @UseBefore(TenantMiddleware, countRequests)
    @UseAfter(ReportErrorMiddleware)
    list(): string[] {
      return [];
    }
  }

  it('are those of the middlewares and of the library', () => {
    const app = createExpressServer({ controllers: [ItemController], middlewares: [AuditMiddleware] });
    const layers = (app.router as unknown as { stack: Layer[] }).stack;
    const ofRoute = layers.flatMap(({ route }) => route?.stack.map(({ name }) => name) ?? []);

    expect(layers.filter(({ route }) => route === undefined).map(({ name }) => name)).toEqual([
      'AuditMiddleware',
      'routingControllersEnd',
      'routingControllersErrorHandler',
    ]);
    expect(ofRoute.filter(name => name !== '<anonymous>' && name !== 'routeHandler')).toEqual([
      'TenantMiddleware',
      'countRequests',
      'ReportErrorMiddleware',
    ]);
    expect(notFoundHandler().name).toBe('routingControllersNotFound');
  });
});

describe('the names of the handlers on Koa', () => {
  @Middleware({ type: 'before' })
  class AuditMiddleware {
    use(_context: Context, next: Next): Promise<unknown> {
      return next();
    }
  }

  class TenantMiddleware {
    use(context: Context, next: Next): Promise<unknown> {
      context.state.callers = callers();
      return next();
    }
  }

  @JsonController('/items')
  class ItemController {
    @Get('/')
    @UseBefore(TenantMiddleware)
    list(@State('callers') names: unknown): unknown {
      return names;
    }
  }

  const server = serve(() => createKoaServer({ controllers: [ItemController], middlewares: [AuditMiddleware] }));

  it('are those of the middlewares and of the library', () => {
    const app = createKoaServer({ controllers: [ItemController], middlewares: [AuditMiddleware] });

    // The other handlers, such as the one of the router, have the names that their packages give them.
    const names = app.middleware.map(({ name }) => name);
    expect(names.filter(name => name === 'AuditMiddleware' || name.startsWith('routingControllers'))).toEqual([
      'AuditMiddleware',
      'routingControllersEnd',
    ]);
  });

  it('show in the stack of an error', async () => {
    expect(await (await fetch(`${server.url}/items`)).json()).toContain('TenantMiddleware');
  });
});
