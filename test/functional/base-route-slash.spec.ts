import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { drivers } from '../utilities/drivers';
import { guardMiddleware, TOKEN } from '../utilities/guard';
import { serve } from '../utilities/listen';

// In front of a route that starts with a slash, a string or a regular expression, a base route loses its trailing
// slashes, as the route prefix does: `@Controller('/users/')` serves /users/list for `@Get('/list')`, never
// /users//list. In front of the empty route, or of a regular expression that does not start with a slash, it keeps one.
// A base route without any slash but those at its end gets a leading one: under a prefix, `@Controller('users')` serves
// /api/users, behind the global middlewares of /api, and never /apiusers. The route of an action is appended to the
// base route: one without its leading slash, such as 'list', would be glued to it, as /userslist, and stops the server
// at startup, as does a route that still does not start with a slash once composed. An optional part that starts with a
// slash gives a string route its slash, in the route of an action as in a base route.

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

@JsonController('api/users/')
class NestedTrailingSlashController {
  @Get('/:id')
  one(@Param('id') id: string): unknown {
    return { id };
  }
}

@JsonController('api/users')
class NestedRegExpController {
  @Get(/^\/(?<id>\d+)$/)
  one(@Param('id') id: string): unknown {
    return { id };
  }
}

@JsonController('api/users/')
class NestedRegExpSlashController {
  @Get(/^(?<id>\d+)$/)
  one(@Param('id') id: string): unknown {
    return { id };
  }
}

@JsonController('{/:tenant}')
class OptionalRegExpController {
  @Get(/^\/(?<id>\d+)$/)
  one(@Param('id') id: string): unknown {
    return { id };
  }
}

@JsonController('/projects/:id')
class RegExpParamBaseController {
  @Get(/^\/tasks$/)
  tasks(): unknown {
    return { tasks: [] };
  }
}

@Controller()
class RelativeRouteController {
  @Get('relative')
  relative(): string {
    return 'relative';
  }
}

@Controller()
class RelativeRegExpController {
  @Get(/^relative$/)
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

// In 0.x, these two answered /list and /users/list: the fix that their error names, `@Get('/list')`, still does.
@JsonController('/')
class GluedRootSlashController {
  @Get('list')
  list(): unknown {
    return [];
  }
}

@JsonController('/users/')
class GluedTrailingSlashController {
  @Get('list')
  list(): unknown {
    return [];
  }
}

@JsonController('/')
class RootSlashController {
  @Get()
  root(): unknown {
    return { base: '/', route: '' };
  }

  @Get('/root-list')
  list(): unknown {
    return { base: '/', route: '/root-list' };
  }
}

@JsonController('//')
class SlashesController {
  @Get('/slashes-list')
  list(): unknown {
    return { base: '//' };
  }
}

@JsonController('/users/')
class TrailingSlashController {
  @Get('/list')
  list(): unknown {
    return { base: '/users/' };
  }
}

@JsonController('/members//')
class TrailingSlashesController {
  @Get('/list')
  list(): unknown {
    return { base: '/members//' };
  }
}

@JsonController('teams/')
class RelativeTrailingSlashController {
  @Get('/list')
  list(): unknown {
    return { base: 'teams/' };
  }
}

@JsonController('/accounts/:id/')
class ParamTrailingSlashController {
  @Get('/posts')
  posts(@Param('id') id: string): unknown {
    return { id };
  }
}

// The empty route is the base route itself, with one trailing slash if it has any, and `@Get('/')` the base route with
// its trailing slash: a default router answers each of them without it too.
@JsonController('/books/')
class EmptyRouteController {
  @Get()
  all(): unknown {
    return { route: '' };
  }
}

@JsonController('/shelves/')
class SlashRouteController {
  @Get('/')
  all(): unknown {
    return { route: '/' };
  }
}

// In front of a regular expression that does not start with a slash, the base route keeps its trailing slash.
@JsonController('/tags/')
class RegExpTrailingSlashController {
  @Get(/^(?<name>[a-z]+)$/)
  one(@Param('name') name: string): unknown {
    return { name };
  }
}

// In front of one that starts with a slash, the base route loses it, as in front of the string routes.
@JsonController('/articles/')
class RegExpSlashController {
  @Get('/list')
  list(): unknown {
    return { route: '/list' };
  }

  @Get(/^\/(?<id>\d+)$/)
  one(@Param('id') id: string): unknown {
    return { id };
  }
}

// The leading slash that this base route lacks is the same for each kind of route.
@JsonController('groups/')
class RegExpRelativeController {
  @Get(/^(?<id>\d+)$/)
  one(@Param('id') id: string): unknown {
    return { id };
  }

  @Get(/^\/named-(?<name>[a-z]+)$/)
  named(@Param('name') name: string): unknown {
    return { name };
  }
}

// Without a prefix or a base route, an expression without a `^` is searched for anywhere in the path.
@JsonController()
class UnanchoredController {
  @Get(/\/export$/)
  export(): unknown {
    return { export: true };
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

  // A regular expression needs no slash behind a base route: it comes right after it.
  @Get(/^-(?<code>[a-z]+)$/)
  coded(@Param('code') code: string): unknown {
    return { code };
  }
}

/**
 * The body of the answer to a GET request, which must be a 200.
 */
async function jsonOf(url: string, headers?: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, { headers });
  expect(response.status).toBe(200);
  return response.json();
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
      const allowed = await fetch(`${server.url}/api/users/1`, { headers: TOKEN });
      expect(allowed.status).toBe(200);
      expect(await allowed.json()).toEqual({ id: '1' });
    });

    it('never glues its routes to the prefix', async () => {
      const response = await fetch(`${server.url}/apiusers/1`, { headers: TOKEN });
      expect(response.status).toBe(404);
    });
  });

  it.each([
    [NestedBaseRouteController, 'NestedBaseRouteController'],
    [NestedTrailingSlashController, 'NestedTrailingSlashController'],
  ])(
    'stops at startup on a route that does not start with a slash once composed, naming the action',
    (controller, name) => {
      for (const routePrefix of [undefined, '/api']) {
        expect(() => create({ routePrefix, controllers: [controller] })).toThrow(
          new TypeError(
            `The route 'api/users/:id' of ${name}.one must start with '/': give the base route of the controller and ` +
              'the route of the action their leading slash.',
          ),
        );
      }
    },
  );

  it.each([
    [NestedRegExpController, 'api/users', 'NestedRegExpController'],
    [NestedRegExpSlashController, 'api/users/', 'NestedRegExpSlashController'],
  ])(
    'stops at startup on a regular expression behind a base route that does not start with a slash, naming the fix',
    (controller, baseRoute, name) => {
      for (const routePrefix of [undefined, '/api']) {
        expect(() => create({ routePrefix, controllers: [controller] })).toThrow(
          new TypeError(
            `The base route '${baseRoute}' of ${name}.one must start with '/', as '/${baseRoute}': a regular ` +
              'expression route matches the base route of its controller as plain text, and without its slash it would ' +
              'answer no request.',
          ),
        );
      }
    },
  );

  // The base route is plain text there: the server would start, and answer no request for a project or a tenant.
  it.each([
    [OptionalRegExpController, '{/:tenant}', 'OptionalRegExpController.one'],
    [RegExpParamBaseController, '/projects/:id', 'RegExpParamBaseController.tasks'],
  ])(
    'stops at startup on a regular expression behind a base route with route syntax, naming the fixes: %p',
    (controller, baseRoute, label) => {
      for (const routePrefix of [undefined, '/api']) {
        expect(() => create({ routePrefix, controllers: [controller] })).toThrow(
          new TypeError(
            `The base route '${baseRoute}' of ${label} must be a plain path, such as '/users', unless the route of the ` +
              'action is a string: a regular expression route matches the base route of its controller as plain text, ' +
              'in which route syntax, such as a parameter or an optional part, has no meaning. Put a parameter in the ' +
              'expression, as a named group.',
          ),
        );
      }
    },
  );

  it('stops at startup on a regular expression without its leading slash, naming the action and the fix', () => {
    for (const routePrefix of [undefined, '/api']) {
      expect(() => create({ routePrefix, controllers: [RelativeRegExpController] })).toThrow(
        new TypeError(
          "The route /^relative$/ of RelativeRegExpController.relative must start with '/', as /^\\/relative$/: every " +
            'path has a slash at its start, and after the routePrefix, so that without its slash the route would answer ' +
            'no request.',
        ),
      );
    }
  });

  it.each([
    [GluedRouteController, 'list', 'GluedRouteController.list'],
    [GluedRootSlashController, 'list', 'GluedRootSlashController.list'],
    [GluedTrailingSlashController, 'list', 'GluedTrailingSlashController.list'],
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

  describe('with base routes that end with slashes', () => {
    const server = serve(() =>
      create({
        controllers: [
          RootSlashController,
          SlashesController,
          TrailingSlashController,
          TrailingSlashesController,
          RelativeTrailingSlashController,
          ParamTrailingSlashController,
        ],
      }),
    );

    it('serves the string routes of the actions under the base routes without their trailing slashes', async () => {
      expect(await jsonOf(`${server.url}/root-list`)).toEqual({ base: '/', route: '/root-list' });
      expect(await jsonOf(`${server.url}/slashes-list`)).toEqual({ base: '//' });
      expect(await jsonOf(`${server.url}/users/list`)).toEqual({ base: '/users/' });
      expect(await jsonOf(`${server.url}/members/list`)).toEqual({ base: '/members//' });
      expect(await jsonOf(`${server.url}/teams/list`)).toEqual({ base: 'teams/' });
    });

    it('serves a base route of slashes only as the root', async () => {
      expect(await jsonOf(`${server.url}/`)).toEqual({ base: '/', route: '' });
    });

    it('reads the parameters of a base route that ends with a slash', async () => {
      expect(await jsonOf(`${server.url}/accounts/7/posts`)).toEqual({ id: '7' });
    });

    it('never answers the paths with an empty segment', async () => {
      for (const path of ['/users//list', '/members//list', '/members///list', '//root-list', '/accounts/7//posts']) {
        expect((await fetch(`${server.url}${path}`)).status).toBe(404);
      }
    });
  });

  describe('with the empty route and the route / behind a base route that ends with a slash', () => {
    const server = serve(() => create({ controllers: [EmptyRouteController, SlashRouteController] }));

    it('answers each of them with and without a trailing slash in the request', async () => {
      for (const path of ['/books', '/books/']) {
        expect(await jsonOf(`${server.url}${path}`)).toEqual({ route: '' });
      }
      for (const path of ['/shelves', '/shelves/']) {
        expect(await jsonOf(`${server.url}${path}`)).toEqual({ route: '/' });
      }
    });
  });

  describe('with regular expression routes behind base routes that end with a slash', () => {
    const server = serve(() =>
      create({ controllers: [RegExpTrailingSlashController, RegExpSlashController, RegExpRelativeController] }),
    );

    it('keeps the slash of the base route for an expression that does not start with one', async () => {
      expect(await jsonOf(`${server.url}/tags/abc`)).toEqual({ name: 'abc' });
      expect(await jsonOf(`${server.url}/groups/42`)).toEqual({ id: '42' });
      for (const path of ['/tagsabc', '/tags//abc', '/groups42', '/groups//42']) {
        expect((await fetch(`${server.url}${path}`)).status).toBe(404);
      }
    });

    it('drops the slash of the base route for an expression that starts with one, as for a string route', async () => {
      expect(await jsonOf(`${server.url}/articles/42`)).toEqual({ id: '42' });
      expect(await jsonOf(`${server.url}/articles/list`)).toEqual({ route: '/list' });
      expect(await jsonOf(`${server.url}/groups/named-abc`)).toEqual({ name: 'abc' });
      for (const path of ['/articles//42', '/articles//list', '/groups//named-abc']) {
        expect((await fetch(`${server.url}${path}`)).status).toBe(404);
      }
    });
  });

  describe('with a regular expression route behind no base route', () => {
    const server = serve(() => create({ controllers: [UnanchoredController] }));

    it('uses an expression without a prefix or a base route as written, anywhere in the path without a ^', async () => {
      expect(await jsonOf(`${server.url}/export`)).toEqual({ export: true });
      expect(await jsonOf(`${server.url}/reports/2026/export`)).toEqual({ export: true });
      expect((await fetch(`${server.url}/export/`)).status).toBe(404);
    });
  });

  describe.each(['/api', 'api/'])('with base routes that end with slashes, under the prefix %s', prefix => {
    const server = serve(() =>
      create({
        routePrefix: prefix,
        controllers: [
          RootSlashController,
          TrailingSlashController,
          EmptyRouteController,
          RegExpTrailingSlashController,
          RegExpSlashController,
          RegExpRelativeController,
        ],
        middlewares: [guardMiddleware(driver)],
      }),
    );

    it('serves the routes under the prefix, behind the global middlewares of the prefix', async () => {
      const answers: [path: string, body: unknown][] = [
        ['/api/users/list', { base: '/users/' }],
        ['/api/root-list', { base: '/', route: '/root-list' }],
        ['/api/books', { route: '' }],
        ['/api/tags/abc', { name: 'abc' }],
        ['/api/articles/42', { id: '42' }],
        ['/api/groups/42', { id: '42' }],
        ['/api/groups/named-abc', { name: 'abc' }],
      ];
      for (const [path, body] of answers) {
        const denied = await fetch(`${server.url}${path}`);
        expect(denied.status).toBe(401);
        expect(await denied.json()).toEqual({ denied: true });
        expect(await jsonOf(`${server.url}${path}`, TOKEN)).toEqual(body);
      }
    });

    it('never answers a path glued to the prefix, with or without the token', async () => {
      for (const path of ['/apiusers/list', '/apiroot-list', '/apitags/abc', '/apigroups/42', '/apigroups/named-abc']) {
        for (const headers of [undefined, TOKEN]) {
          expect((await fetch(`${server.url}${path}`, { headers })).status).toBe(404);
        }
      }
    });

    it('serves the empty route of a base route of slashes only as the prefix itself', async () => {
      expect(await jsonOf(`${server.url}/api`, TOKEN)).toEqual({ base: '/', route: '' });
      expect(await jsonOf(`${server.url}/api/`, TOKEN)).toEqual({ base: '/', route: '' });
    });

    it('never answers the paths with an empty segment', async () => {
      for (const path of ['/api/users//list', '/api//root-list', '/api/articles//42', '/api/groups//42']) {
        expect((await fetch(`${server.url}${path}`, { headers: TOKEN })).status).toBe(404);
      }
    });
  });

  describe('with the routes that keep their slash', () => {
    const server = serve(() => create({ controllers: [ListController] }));

    it('serves the base route for an empty route, and each form of an optional part', async () => {
      expect(await (await fetch(`${server.url}/lists`)).json()).toEqual({ all: true });
      expect(await (await fetch(`${server.url}/lists/5`)).json()).toEqual({ id: '5' });
    });

    it('puts a regular expression without a slash right after the base route', async () => {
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
