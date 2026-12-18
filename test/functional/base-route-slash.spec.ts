import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { Param } from '../../src/decorators/param.decorator';
import type { AnyClass } from '../../src/index';
import type { ExpressMiddlewareInterface } from '../../src/express';
import type { KoaMiddlewareInterface } from '../../src/koa';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';

// A base route without any slash gets a leading one, for string routes as for regular expression routes: under a
// prefix, `@Controller('users')` serves /api/users, behind the global middlewares of /api, and never /apiusers. The
// route of an action is appended to the base route as written: one without its leading slash, such as 'list', would be
// glued to it, as /userslist, and one after a base route that ends with a slash would give the path an empty segment,
// as /users//list. Both stop the server at startup, as does a route that still does not start with a slash once
// composed. An optional part that starts with a slash gives a route its slash, in the route of an action as in a base
// route.

@JsonController('users')
class UserController {
  @Get('/:id')
  one(@Param('id') id: string): unknown {
    return { id };
  }
}

@JsonController('api/users')
class NestedBaseRouteController {
  @Get('/:id')
  one(@Param('id') id: string): unknown {
    return { id };
  }
}

@Controller()
class RelativeRouteController {
  @Get('relative')
  relative(): string {
    return 'relative';
  }
}

@JsonController('/users')
class GluedRouteController {
  @Get('list')
  list(): unknown {
    return [];
  }
}

@JsonController('/')
class RootSlashController {
  @Get('list')
  list(): unknown {
    return [];
  }
}

@JsonController('/users/')
class TrailingSlashController {
  @Get('/list')
  list(): unknown {
    return [];
  }
}

// The fixes that the errors of the two controllers above name: no base route rather than '/', and a base route
// without its trailing slash, with the route of the action starting with a slash.
@JsonController()
class RootController {
  @Get('/list')
  list(): unknown {
    return { root: true };
  }
}

@JsonController('/users')
class UserListController {
  @Get('/list')
  list(): unknown {
    return { users: true };
  }
}

@JsonController('{/:tenant}')
class TenantController {
  @Get('/members')
  members(@Param('tenant', { required: false }) tenant?: string): unknown {
    return { tenant: tenant ?? null };
  }
}

@JsonController()
class OptionalRootController {
  @Get('{/:id}')
  one(@Param('id', { required: false }) id?: string): unknown {
    return { id: id ?? null };
  }
}

@JsonController('/lists')
class ListController {
  // The empty route is the base route itself.
  @Get('')
  all(): unknown {
    return { all: true };
  }

  // An optional part that starts with a slash has it in each of its forms.
  @Get('{/:id}')
  one(@Param('id', { required: false }) id?: string): unknown {
    return { id: id ?? null };
  }

  // A regular expression route is composed as written, its own way.
  @Get(/^-(?<code>[a-z]+)$/)
  coded(@Param('code') code: string): unknown {
    return { code };
  }
}

/**
 * A global middleware of the given driver that answers 401 to the requests without the token.
 */
function guardMiddleware(driver: string): AnyClass {
  if (driver === 'express') {
    @Middleware({ type: 'before' })
    class ExpressGuard implements ExpressMiddlewareInterface {
      use(
        request: { headers: Record<string, unknown> },
        response: { status(code: number): { json(body: unknown): void } },
        next: () => void,
      ): void {
        if (request.headers['x-token'] === 'secret') next();
        else response.status(401).json({ denied: true });
      }
    }
    return ExpressGuard;
  }
  @Middleware({ type: 'before' })
  class KoaGuard implements KoaMiddlewareInterface {
    use(context: { headers: Record<string, unknown>; status: number; body: unknown }, next: () => Promise<unknown>) {
      if (context.headers['x-token'] === 'secret') return next();
      context.status = 401;
      context.body = { denied: true };
      return Promise.resolve();
    }
  }
  return KoaGuard;
}

describe.each(drivers)('the slashes of base routes and of the routes of actions on %s', (driver, create) => {
  describe('without a prefix', () => {
    const server = serve(() => create({ controllers: [UserController] }));

    it('serves its routes under the base route with its slash', async () => {
      const response = await fetch(`${server.url}/users/1`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ id: '1' });
    });
  });

  describe('under a prefix', () => {
    const server = serve(() =>
      create({ routePrefix: '/api', controllers: [UserController], middlewares: [guardMiddleware(driver)] }),
    );

    it('serves its routes under the prefix, behind the global middlewares of the prefix', async () => {
      const denied = await fetch(`${server.url}/api/users/1`);
      expect(denied.status).toBe(401);
      expect(await denied.json()).toEqual({ denied: true });
      const allowed = await fetch(`${server.url}/api/users/1`, { headers: { 'x-token': 'secret' } });
      expect(allowed.status).toBe(200);
      expect(await allowed.json()).toEqual({ id: '1' });
    });

    it('never glues its routes to the prefix', async () => {
      const response = await fetch(`${server.url}/apiusers/1`, { headers: { 'x-token': 'secret' } });
      expect(response.status).toBe(404);
    });
  });

  it('stops at startup on a route that does not start with a slash once composed, naming the action', () => {
    for (const routePrefix of [undefined, '/api']) {
      expect(() => create({ routePrefix, controllers: [NestedBaseRouteController] })).toThrow(
        new TypeError(
          "The route 'api/users/:id' of NestedBaseRouteController.one must start with '/': give the base route of the " +
            'controller and the route of the action their leading slash.',
        ),
      );
    }
  });

  it.each([
    [GluedRouteController, 'list', 'GluedRouteController.list'],
    [RelativeRouteController, 'relative', 'RelativeRouteController.relative'],
  ])(
    'stops at startup on the route of an action without its leading slash, naming the action and the fix',
    (controller, route, label) => {
      for (const routePrefix of [undefined, '/api']) {
        expect(() => create({ routePrefix, controllers: [controller] })).toThrow(
          new TypeError(
            `The route '${route}' of ${label} must start with '/', as '/${route}': the route of an action is ` +
              'appended to the base route of its controller as written, so that without its slash it would be glued ' +
              'to it.',
          ),
        );
      }
    },
  );

  it.each([
    [
      RootSlashController,
      "The base route '/' of the controller of RootSlashController.list must not end with '/': give the controller no " +
        "base route, and the action the route '/list'.",
      '//list',
    ],
    [
      TrailingSlashController,
      "The base route '/users/' of the controller of TrailingSlashController.list must not end with '/': give the " +
        "controller the base route '/users', and the action the route '/list'.",
      '/users//list',
    ],
  ])(
    'stops at startup on a base route that ends with a slash, naming the action and the fix',
    (controller, fix, path) => {
      for (const routePrefix of [undefined, '/api']) {
        expect(() => create({ routePrefix, controllers: [controller] })).toThrow(
          new TypeError(
            `${fix} The route of an action starts with a slash and is appended to the base route as written, so that ` +
              `the path would hold an empty segment, as '${path}'.`,
          ),
        );
      }
    },
  );

  describe('with the fixes that the errors name', () => {
    const server = serve(() => create({ controllers: [RootController, UserListController] }));

    it('serves the paths that the decorators spell', async () => {
      expect(await (await fetch(`${server.url}/list`)).json()).toEqual({ root: true });
      expect(await (await fetch(`${server.url}/users/list`)).json()).toEqual({ users: true });
    });
  });

  describe('with the routes that keep their slash', () => {
    const server = serve(() => create({ controllers: [ListController] }));

    it('serves the base route for an empty route, and each form of an optional part', async () => {
      expect(await (await fetch(`${server.url}/lists`)).json()).toEqual({ all: true });
      expect(await (await fetch(`${server.url}/lists/5`)).json()).toEqual({ id: '5' });
    });

    it('composes a regular expression route as written', async () => {
      expect(await (await fetch(`${server.url}/lists-abc`)).json()).toEqual({ code: 'abc' });
    });
  });

  describe.each([undefined, '/api'])(
    'with an optional part that gives the route its slash, under the prefix %s',
    prefix => {
      const server = serve(() =>
        create({ routePrefix: prefix, controllers: [TenantController, OptionalRootController] }),
      );
      const path = prefix ?? '';

      it('serves each form of the optional part of a base route', async () => {
        expect(await (await fetch(`${server.url}${path}/members`)).json()).toEqual({ tenant: null });
        expect(await (await fetch(`${server.url}${path}/acme/members`)).json()).toEqual({ tenant: 'acme' });
      });

      it('serves each form of the optional part of an action under no base route', async () => {
        expect(await (await fetch(`${server.url}${path}/`)).json()).toEqual({ id: null });
        expect(await (await fetch(`${server.url}${path}/5`)).json()).toEqual({ id: '5' });
      });
    },
  );
});
