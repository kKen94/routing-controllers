import {
  type Action,
  type AnyClass,
  Authorized,
  Get,
  HttpCode,
  JsonController,
  Param,
  Redirect,
  RoutePrefix,
  UseBefore,
} from '../../src/index';
import { drivers } from '../utilities/drivers';
import { guardMiddleware, TOKEN } from '../utilities/guard';
import { listen, type Listening, serve } from '../utilities/listen';

// @RoutePrefix() writes the prefix of a group of controllers once, on the class that they extend, next to its
// @Authorized() and its middlewares (#531). The prefixes of a class and of its ancestors add up, between the
// routePrefix of the server and the base route of the controller.

/** A middleware for both drivers that marks the responses with a name. */
function marker(name: string) {
  return (...args: any[]): unknown => {
    if (args.length === 3) args[1].setHeader('x-marker', name);
    else args[0].set('x-marker', name);
    return args[args.length - 1]();
  };
}

@Authorized('admin')
@UseBefore(marker('admin'))
@RoutePrefix('/admin')
abstract class AdminController {}

@JsonController('/users')
class AdminUserController extends AdminController {
  @Get('/')
  list(): unknown {
    return ['ada'];
  }

  @Get('/old')
  @Redirect('new')
  old(): void {}

  @Get('/new')
  @HttpCode(202)
  current(): unknown {
    return { current: true };
  }

  @Get(/^\/(?<id>\d+)$/)
  one(@Param('id') id: number): unknown {
    return { id };
  }
}

@UseBefore(marker('billing'))
@RoutePrefix('billing/')
abstract class BillingController extends AdminController {}

@JsonController('/invoices')
@RoutePrefix('/2026')
class InvoiceController extends BillingController {
  @Get('/:id')
  one(@Param('id') id: number): unknown {
    return { invoice: id };
  }
}

@RoutePrefix('/tenants/:tenant')
abstract class TenantController {}

@JsonController('/users')
class TenantUserController extends TenantController {
  @Get('/:id')
  one(@Param('tenant') tenant: string, @Param('id') id: number): unknown {
    return { tenant, id };
  }
}

/** Any class, as a mixin takes it: experimentalDecorators need the parameters of its constructor as any. */
type Mixable = new (...args: any[]) => object;

/** A mixin that puts the controllers it makes under /audited. */
function audited<T extends Mixable>(base: T): T {
  @RoutePrefix('/audited')
  class Audited extends base {}
  return Audited;
}

@JsonController('/reports')
class AuditedReportController extends audited(AdminController as unknown as Mixable) {
  @Get('/')
  list(): unknown {
    return ['audited'];
  }
}

const asAdmin = { 'x-roles': 'admin' };

/** Lets the requests through that carry each of the roles in their header. */
function hasRoles(action: Action, roles: string[]): boolean {
  const { headers } = action.request as { headers: Record<string, string | undefined> };
  return roles.every(role => (headers['x-roles'] ?? '').split(',').includes(role));
}

describe.each(drivers)('@RoutePrefix() on %s', (driver, create) => {
  const server = serve(() =>
    create({
      routePrefix: '/api',
      controllers: [AdminUserController, InvoiceController, TenantUserController, AuditedReportController],
      authorizationChecker: hasRoles,
    }),
  );

  const get = (path: string, headers: Record<string, string> = asAdmin) => fetch(`${server.url}${path}`, { headers });

  it('goes between the routePrefix of the server and the base route of the controllers that extend the class', async () => {
    const response = await get('/api/admin/users');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(['ada']);
    for (const path of ['/admin/users', '/api/users', '/users']) expect((await get(path)).status).toBe(404);
  });

  it('adds up from the farthest ancestor down to the controller, whose own prefix goes before its base route', async () => {
    const response = await get('/api/admin/billing/2026/invoices/42');

    expect(await response.json()).toEqual({ invoice: 42 });
    for (const path of [
      '/api/billing/2026/invoices/42',
      '/api/admin/invoices/42',
      '/api/2026/invoices/42',
      '/api/billing/admin/2026/invoices/42',
    ]) {
      expect((await get(path)).status).toBe(404);
    }
  });

  it('adds up where the middlewares of the nearest class replace those of its ancestors', async () => {
    expect((await get('/api/admin/users')).headers.get('x-marker')).toBe('admin');
    expect((await get('/api/admin/billing/2026/invoices/42')).headers.get('x-marker')).toBe('billing');
  });

  it('leaves the other decorators of the class to guard the actions under it', async () => {
    expect((await get('/api/admin/users', {})).status).toBe(403);
    expect((await get('/api/admin/billing/2026/invoices/42', {})).status).toBe(403);
  });

  it('goes in front of a regular expression route, as a base route does', async () => {
    expect(await (await get('/api/admin/users/42')).json()).toEqual({ id: 42 });
    expect((await get('/api/admin/users/x')).status).toBe(404);
  });

  it('gives its parameters to the actions, which read them with @Param()', async () => {
    const response = await get('/api/tenants/acme/users/7');

    expect(await response.json()).toEqual({ tenant: 'acme', id: 7 });
  });

  it('counts on a class made by a mixin as on any ancestor', async () => {
    expect(await (await get('/api/admin/audited/reports')).json()).toEqual(['audited']);
  });

  it('is in the route that a relative redirect starts from', async () => {
    const response = await get('/api/admin/users/old');

    expect(new URL(response.url).pathname).toBe('/api/admin/users/new');
    expect(response.status).toBe(202);
  });
});

describe.each(drivers)('@RoutePrefix() at the start of a server on %s', (driver, create) => {
  let server: Listening | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  function controllerUnder(prefix: string, route: string | RegExp): AnyClass {
    @RoutePrefix(prefix)
    abstract class GroupController {}
    @JsonController('/items')
    class ItemController extends GroupController {
      @Get(route)
      list(): unknown {
        return ['item'];
      }
    }
    return ItemController;
  }

  it('leaves the global middlewares alone, which only the routePrefix limits', async () => {
    server = await listen(
      create({ controllers: [controllerUnder('/admin', '/')], middlewares: [guardMiddleware(driver)] }),
    );

    for (const path of ['/admin/items', '/elsewhere']) expect((await fetch(`${server.url}${path}`)).status).toBe(401);
    expect((await fetch(`${server.url}/admin/items`, { headers: TOKEN })).status).toBe(200);
    expect((await fetch(`${server.url}/elsewhere`, { headers: TOKEN })).status).toBe(404);
  });

  it('stops the server when it has a slash but not in front, with the fix', () => {
    expect(() => create({ controllers: [controllerUnder('api/admin', '/')] })).toThrow(
      new TypeError("The route prefix 'api/admin' of GroupController must start with '/', as '/api/admin'."),
    );
  });

  it('stops the server when it has parameters in front of a regular expression route, as a base route does', () => {
    expect(() => create({ controllers: [controllerUnder('/tenants/:tenant', /^\/(\d+)$/)] })).toThrow(
      new TypeError(
        "The base route '/tenants/:tenant/items' of ItemController.list must be a plain path, such as '/users', " +
          'unless the route of the action is a string: a regular expression route matches the base route of its ' +
          'controller as plain text, in which route syntax, such as a parameter or an optional part, has no meaning. ' +
          'Put a parameter in the expression, as a named group.',
      ),
    );
  });

  it('does nothing on a class that no listed controller extends', async () => {
    @RoutePrefix('not/checked')
    abstract class UnusedController {}
    @JsonController('/unlisted')
    class UnlistedController extends UnusedController {
      @Get('/')
      list(): unknown {
        return [];
      }
    }
    expect(Object.getPrototypeOf(UnlistedController)).toBe(UnusedController);
    server = await listen(create({ controllers: [controllerUnder('/admin', '/')] }));

    expect((await fetch(`${server.url}/admin/items`)).status).toBe(200);
  });
});

// A server on Koa answers the methods that a route does not take, with those it takes.
describe('@RoutePrefix() in the requests that no route answers', () => {
  const [, [, createKoa]] = drivers;
  const server = serve(() => createKoa({ controllers: [AdminUserController], authorizationChecker: hasRoles }));

  it('counts as a part of the route', async () => {
    const response = await fetch(`${server.url}/admin/users`, { method: 'DELETE' });

    expect([response.status, response.headers.get('allow')]).toEqual([405, 'HEAD, GET']);
    expect((await fetch(`${server.url}/users`, { method: 'DELETE' })).status).toBe(404);
  });
});
