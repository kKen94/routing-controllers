import Router from '@koa/router';
import express from 'express';
import Koa from 'koa';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { createExecutor } from '../../src/driver/create-executor';
import type { AnyClass, RoutingControllersOptions } from '../../src/index';
import { useExpressServer } from '../../src/express';
import type { ExpressMiddlewareInterface } from '../../src/express';
import { KoaDriver } from '../../src/koa';
import type { KoaMiddlewareInterface } from '../../src/koa';
import { drivers } from '../utilities/drivers';
import { Listenable, Listening, listen } from '../utilities/listen';

// The route prefix is normalized once and honoured by both drivers, for the routes and the global middlewares alike
// (ideas of #1560), in every letter case that the router matches; regular expression routes keep their
// flags and compose with the controller route and the prefix; Koa gives them their parameters.

@JsonController('/items')
class ItemController {
  @Get('/')
  all(): unknown {
    return ['first', 'second'];
  }
}

@JsonController('/api')
class RegExpController {
  @Get(/^\/ping$/i)
  ping(): unknown {
    return { pong: true };
  }

  @Get(/^\/named\/(?<id>\d+)$/)
  named(@Param('id') id: number): unknown {
    return { id };
  }

  @Get(/^\/positional\/(\d+)\/(\w+)$/)
  positional(@Param('0') first: string, @Param('1') second: string): unknown {
    return { first, second };
  }

  @Get(/^\/optional(?:\/(?<page>\d+))?$/)
  optional(@Param('page', { required: false }) page: number): unknown {
    return { page: page ?? null };
  }
}

@Controller()
class RootRegExpController {
  @Get(/^\/root\/(?<slug>[a-z-]+)$/)
  root(@Param('slug') slug: string): string {
    return slug;
  }

  @Get(/^\/raw\/([^/]+)$/)
  raw(@Param('0') value: string): string {
    return value;
  }
}

// Without a prefix or a base route in front, a regular expression route is registered as written, its g and y flags
// aside: with them, a match would start where the last one, of another request, ended.
@Controller()
class StatefulFlagsController {
  @Get(/^\/global\/(?<id>\d+)$/g)
  global(@Param('id') id: string): string {
    return id;
  }

  @Get(/^\/sticky$/y)
  sticky(): string {
    return 'sticky';
  }
}

/**
 * A global middleware of the given driver that marks the responses it saw.
 */
function markingMiddleware(driver: string): AnyClass {
  if (driver === 'express') {
    @Middleware({ type: 'before' })
    class MarkingExpressMiddleware implements ExpressMiddlewareInterface {
      use(_request: unknown, response: { setHeader(name: string, value: string): void }, next: () => void): void {
        response.setHeader('x-global-middleware', 'ran');
        next();
      }
    }
    return MarkingExpressMiddleware;
  }
  @Middleware({ type: 'before' })
  class MarkingKoaMiddleware implements KoaMiddlewareInterface {
    use(context: { set(name: string, value: string): void }, next: () => Promise<unknown>): Promise<unknown> {
      context.set('x-global-middleware', 'ran');
      return next();
    }
  }
  return MarkingKoaMiddleware;
}

/**
 * A global middleware of the given driver that answers 401 to the requests without the token, as an authentication
 * middleware does.
 */
function guardMiddleware(driver: string): AnyClass {
  if (driver === 'express') {
    @Middleware({ type: 'before' })
    class GuardExpressMiddleware implements ExpressMiddlewareInterface {
      use(
        request: { headers: Record<string, string | string[] | undefined> },
        response: { status(code: number): { json(body: unknown): void } },
        next: () => void,
      ): void {
        if (request.headers['x-token'] === 'secret') {
          next();
          return;
        }
        response.status(401).json({ denied: true });
      }
    }
    return GuardExpressMiddleware;
  }
  @Middleware({ type: 'before' })
  class GuardKoaMiddleware implements KoaMiddlewareInterface {
    use(
      context: { headers: Record<string, string | string[] | undefined>; status: number; body: unknown },
      next: () => Promise<unknown>,
    ): Promise<unknown> {
      if (context.headers['x-token'] === 'secret') return next();
      context.status = 401;
      context.body = { denied: true };
      return Promise.resolve();
    }
  }
  return GuardKoaMiddleware;
}

/**
 * A server of the given driver whose router tells letter cases apart: Express with its 'case sensitive routing'
 * setting, Koa with a case-sensitive @koa/router.
 */
function caseSensitiveServer(driver: string, options: RoutingControllersOptions): Listenable {
  if (driver === 'express') {
    const app = express();
    app.set('case sensitive routing', true);
    return useExpressServer(app, options);
  }
  const koaDriver = new KoaDriver(new Koa(), new Router({ sensitive: true }));
  createExecutor(koaDriver, options);
  return koaDriver.koa;
}

describe.each(drivers)('the route prefix on %s', (driver, create) => {
  let server: Listening | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it.each(['api/v1', '/api/v1', 'api/v1/', '/api/v1/', '//api//v1/'])(
    "serves the actions, and runs the global middlewares, under '%s'",
    async routePrefix => {
      server = await listen(
        create({ routePrefix, controllers: [ItemController], middlewares: [markingMiddleware(driver)] }),
      );

      const response = await fetch(`${server.url}/api/v1/items`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(['first', 'second']);
      expect(response.headers.get('x-global-middleware')).toBe('ran');

      expect((await fetch(`${server.url}/items`)).status).toBe(404);
      expect((await fetch(`${server.url}/api/v1//items`)).status).toBe(404);
    },
  );

  it.each(['app/', '/app/', 'app'])("serves the actions under '%s' at /app", async routePrefix => {
    server = await listen(create({ routePrefix, controllers: [ItemController] }));
    expect((await fetch(`${server.url}/app/items`)).status).toBe(200);
    expect((await fetch(`${server.url}/app//items`)).status).toBe(404);
  });

  it('runs the global middlewares only under the prefix', async () => {
    server = await listen(
      create({ routePrefix: '/app', controllers: [ItemController], middlewares: [markingMiddleware(driver)] }),
    );
    for (const path of ['/app', '/app/items', '/app/unknown']) {
      expect((await fetch(`${server.url}${path}`)).headers.get('x-global-middleware')).toBe('ran');
    }
    for (const path of ['/', '/items', '/application', '/other/app']) {
      expect((await fetch(`${server.url}${path}`)).headers.get('x-global-middleware')).toBeNull();
    }
  });

  // The routers match paths in any letter case by default: a guard that a request could skip by writing the prefix
  // in capitals would let it reach the action.
  it.each(['/api/items', '/API/items', '/Api/items', '/api/ITEMS', '/API/items/'])(
    'runs the global middlewares for %s, as the router matches the prefix in any letter case',
    async path => {
      server = await listen(
        create({ routePrefix: '/api', controllers: [ItemController], middlewares: [guardMiddleware(driver)] }),
      );
      const denied = await fetch(`${server.url}${path}`);
      expect(denied.status).toBe(401);
      expect(await denied.json()).toEqual({ denied: true });
      const allowed = await fetch(`${server.url}${path}`, { headers: { 'x-token': 'secret' } });
      expect(allowed.status).toBe(200);
      expect(await allowed.json()).toEqual(['first', 'second']);
    },
  );

  it('follows a router that tells letter cases apart', async () => {
    server = await listen(
      caseSensitiveServer(driver, {
        routePrefix: '/api',
        controllers: [ItemController],
        middlewares: [markingMiddleware(driver)],
      }),
    );
    const exact = await fetch(`${server.url}/api/items`);
    expect(exact.status).toBe(200);
    expect(exact.headers.get('x-global-middleware')).toBe('ran');
    const other = await fetch(`${server.url}/API/items`);
    expect(other.status).toBe(404);
    expect(other.headers.get('x-global-middleware')).toBeNull();
  });

  it('runs the global middlewares everywhere without a prefix', async () => {
    server = await listen(
      create({ routePrefix: '/', controllers: [ItemController], middlewares: [markingMiddleware(driver)] }),
    );
    expect((await fetch(`${server.url}/items`)).status).toBe(200);
    expect((await fetch(`${server.url}/elsewhere`)).headers.get('x-global-middleware')).toBe('ran');
  });

  it.each([':version', '/api/*', '/api/(v1)', '/api/v1?', '/api/{v1}'])(
    "stops at startup on the prefix '%s'",
    routePrefix => {
      expect(() => create({ routePrefix, controllers: [ItemController] })).toThrow(
        new TypeError(
          `The routePrefix '${routePrefix}' must be a plain path such as '/api/v1': it cannot hold route ` +
            'parameters, wildcards or patterns.',
        ),
      );
    },
  );

  describe('regular expression routes', () => {
    it('keep their flags, and compose with the controller route and the prefix', async () => {
      server = await listen(create({ routePrefix: '/v1', controllers: [RegExpController, RootRegExpController] }));

      const ping = await fetch(`${server.url}/v1/api/PING`);
      expect(ping.status).toBe(200);
      expect(await ping.json()).toEqual({ pong: true });

      expect((await fetch(`${server.url}/v1/api/ping/`)).status).toBe(200);
      expect((await fetch(`${server.url}/api/ping`)).status).toBe(404);
      expect((await fetch(`${server.url}/v1/api/ping/extra`)).status).toBe(404);
      expect((await fetch(`${server.url}/v1/root/a-slug`)).status).toBe(200);
    });

    it('run the global middlewares of their prefix in every letter case that the i flag matches', async () => {
      server = await listen(
        create({ routePrefix: '/v1', controllers: [RegExpController], middlewares: [guardMiddleware(driver)] }),
      );
      for (const path of ['/v1/api/ping', '/V1/API/PING', '/V1/api/Ping/']) {
        expect((await fetch(`${server.url}${path}`)).status).toBe(401);
        const allowed = await fetch(`${server.url}${path}`, { headers: { 'x-token': 'secret' } });
        expect(allowed.status).toBe(200);
        expect(await allowed.json()).toEqual({ pong: true });
      }
    });

    // The same route several times in a row: a request to another route can reset the state of the expression.
    it('drop the g and y flags without a prefix or a base route, so that every request matches', async () => {
      server = await listen(create({ controllers: [StatefulFlagsController] }));
      for (const [path, body] of [
        ['/global/7', '7'],
        ['/sticky', 'sticky'],
      ]) {
        const answers: unknown[] = [];
        for (let attempt = 0; attempt < 3; attempt++) {
          const response = await fetch(`${server.url}${path}`);
          answers.push([response.status, await response.text()]);
        }
        expect(answers).toEqual([
          [200, body],
          [200, body],
          [200, body],
        ]);
      }
    });

    it('give their named and positional captures to @Param()', async () => {
      server = await listen(create({ controllers: [RegExpController, RootRegExpController] }));

      expect(await (await fetch(`${server.url}/api/named/42`)).json()).toEqual({ id: 42 });
      expect(await (await fetch(`${server.url}/api/positional/7/seven`)).json()).toEqual({
        first: '7',
        second: 'seven',
      });
      expect(await (await fetch(`${server.url}/root/a-slug`)).text()).toBe('a-slug');
      expect((await fetch(`${server.url}/api/named/x`)).status).toBe(404);
      // An optional group that matched nothing gives no value.
      expect(await (await fetch(`${server.url}/api/optional/3`)).json()).toEqual({ page: 3 });
      expect(await (await fetch(`${server.url}/api/optional`)).json()).toEqual({ page: null });
      expect(await (await fetch(`${server.url}/raw/a%20b`)).text()).toBe('a b');
    });

    it('answer a capture that is not valid percent-encoding with a 400, as the router of Express does', async () => {
      server = await listen(create({ controllers: [RootRegExpController] }));
      const response = await fetch(`${server.url}/raw/%E0%A4%A`);
      // The default error handler answers it without quoting the request. @koa/router would keep such a value as
      // it is: the Koa driver checks the captures itself.
      expect([response.status, await response.text()]).toEqual([400, 'Bad Request']);
    });
  });
});
