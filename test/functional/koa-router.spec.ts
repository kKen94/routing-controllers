import Router from '@koa/router';
import type { RouterContext, RouterInstance } from '@koa/router';
import Koa from 'koa';
import type { Middleware } from 'koa';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { createExecutor } from '../../src/driver/create-executor';
import { KoaDriver } from '../../src/koa';
import { guardMiddleware, TOKEN } from '../utilities/guard';
import { listen } from '../utilities/listen';
import type { Listenable } from '../utilities/listen';

// KoaDriver registers the routes in a router of the application, when it gets one.

@JsonController('/notes')
class NoteController {
  @Get()
  all(): unknown {
    return ['first'];
  }
}

/**
 * An application whose driver has the given router, behind a guard on the prefix /api, after a middleware of its own.
 */
function applicationOf(router: RouterInstance, before?: Middleware): Listenable {
  const app = new Koa();
  if (before) app.use(before);
  createExecutor(new KoaDriver(app, router), {
    routePrefix: '/api',
    controllers: [NoteController],
    middlewares: [guardMiddleware('koa')],
  });
  return app;
}

/**
 * The statuses of the answers to a request for the path, without the token of the guard and with it.
 */
async function statusesOf(app: Listenable, path: string): Promise<number[]> {
  const server = await listen(app);
  try {
    return await Promise.all(
      [undefined, TOKEN].map(async headers => (await fetch(`${server.url}${path}`, { headers })).status),
    );
  } finally {
    await server.close();
  }
}

describe('a router of the application, given to KoaDriver', () => {
  it('has the routes of the actions, next to those of the application', async () => {
    const router = new Router();
    router.get('/health', context => {
      context.body = 'up';
    });

    expect(await statusesOf(applicationOf(router), '/api/notes')).toEqual([401, 200]);
    expect(await statusesOf(applicationOf(router), '/health')).toEqual([200, 200]);
    expect(await statusesOf(applicationOf(new Router({ prefix: '' })), '/api/notes')).toEqual([401, 200]);
  });

  // The global middlewares run under the routePrefix, which such a router would put its own prefix in front of.
  it.each([
    ['its prefix option', () => new Router({ prefix: '/v1' })],
    ['its prefix method', () => new Router().prefix('/v1')],
  ])('stops the server at startup with a prefix of its own, from %s', (_source, createRouter) => {
    expect(() => applicationOf(createRouter())).toThrow(
      new TypeError(
        "The router of KoaDriver has a prefix of its own, '/v1', where the global middlewares would not run: create " +
          'it without the prefix, and use the routePrefix option.',
      ),
    );
  });

  // @koa/router matches another path than that of the request when the application gives it one: the guard must run for
  // the path of the route.
  it('has the global middlewares run for the path that the router matches', async () => {
    const rewrite: Middleware = (context, next) => {
      if (context.path === '/old-notes') (context as Partial<RouterContext>).newRouterPath = '/api/notes';
      return next();
    };

    expect(await statusesOf(applicationOf(new Router(), rewrite), '/old-notes')).toEqual([401, 200]);
    expect(await statusesOf(applicationOf(new Router(), rewrite), '/old')).toEqual([404, 404]);
    expect(await statusesOf(applicationOf(new Router({ routerPath: '/api/notes' })), '/any')).toEqual([401, 200]);
  });
});
