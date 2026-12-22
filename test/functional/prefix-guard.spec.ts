import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import type { AnyClass } from '../../src/index';
import { drivers, ServerFactory, strictServers } from '../utilities/drivers';
import { guardMiddleware, TOKEN } from '../utilities/guard';
import { listen } from '../utilities/listen';

// Under a routePrefix, the global middlewares run for the prefix itself and for the paths under it. A route glued to the
// prefix, such as /apiusers/42 under /api, would answer without them, and without the authentication guard that is one
// of them: whatever its base route and its own route are, an action answers only under the prefix, behind the guard.

const servers: [name: string, driver: string, create: ServerFactory][] = [
  ...drivers.map(([driver, create]): [string, string, ServerFactory] => [driver, driver, create]),
  ...strictServers,
];

/**
 * The base routes behind which every route below is served, all at once. Without a base route, or with one of slashes
 * only, the route comes right after the prefix.
 */
const BASE_ROUTES = ['/users', 'users', '/users/', 'users/', '/users//', 'users//', '/', '//'];
const NO_BASE_ROUTES = [undefined, ''];

/**
 * Routes with a path that each of them answers under the prefix, behind one of the base routes: string routes, then
 * regular expressions that start with a slash, that may, and whose start, such as a group, does not tell.
 */
const ROUTES: [route: string | RegExp | undefined, path: string][] = [
  [undefined, '/api/users/'],
  ['/', '/api/users/'],
  ['/list', '/api/users/list'],
  ['{/:id}', '/api/users/42'],
  [/^\/(\d+)$/, '/api/users/42'],
  [/\/users|\/\d+/, '/api/users/42'],
  [/^\/?(\d+)$/, '/api/users/42'],
  [/^\/*users$/, '/api/users'],
  [/^\/users|\d+$/, '/api/users/42'],
  [/^users|\/\d+$/, '/api/users/users'],
  [/^(\d+)$/, '/api/users/42'],
  [/^(?:users|posts)$/, '/api/users/posts'],
  [/^(?:\/users|users)$/, '/api/users'],
  [/^(\/)?(\d+)$/, '/api/42'],
  [/^(?!\/).+$/, '/api/users/list'],
  [/^[a-z]+$/, '/api/users/list'],
  [/^[/a-z]+$/, '/api/list/list'],
  [/^[^/]+$/, '/api/users/list'],
  [/^.+$/, '/api/users/list/42'],
  [/.*/, '/api/anything'],
  [/^\D+\d*$/, '/api/users/list-42'],
  [/^\W?\d+$/, '/api/users/-42'],
  [/^\x75sers$/, '/api/users/users'],
  [/^(?:users|\/users)$/i, '/API/USERS'],
];

/**
 * Regular expressions that start with something else than a slash for certain: without a base route, they stop the
 * server at startup, under any prefix.
 */
const UNSLASHED_ROUTES: [route: RegExp, path: string][] = [
  [/^\d+$/, '/api/users/42'],
  [/^\d+(?:\/|$)/, '/api/users/42/'],
  [/^users$/, '/api/users/users'],
  [/^-(\d+)$/, '/api/users-42'],
  [/users|posts/, '/api/users/posts'],
];

/**
 * Regular expressions of a controller without a base route, each with the paths under the prefix that it answers: the
 * path after the prefix starts with a slash, and one that cannot match it answers nothing at all.
 */
const ROOT_ROUTES: [route: RegExp, answered: string[]][] = [
  [/^\/(?:users|posts)$/, ['/api/users', '/api/users/', '/api/posts']],
  [/^\/(?:users|posts)$/i, ['/api/users', '/api/users/', '/api/posts', '/API/users']],
  [/^(?:users|posts)$/, []],
  [/(?:users|posts)/, []],
  [/^[a-z]+$/, []],
  [/^(\d+)$/, []],
  [/^(?:\/users|posts)$/, ['/api/users', '/api/users/']],
  [/^\/?users$/, ['/api/users', '/api/users/']],
];

/**
 * Paths glued to the prefix, in the forms that the base routes and the routes above could give them, and one with an
 * escaped letter in the prefix, which the routers match as written.
 */
const GLUED_PATHS = [
  ...['/apiusers', '/apiusers/', '/apiusers/42', '/apiusers42', '/apiusers-42', '/apiusers/users', '/apiusers/list'],
  ...['/apiposts', '/api42', '/api-42', '/apilist', '/apianything', '/APIUSERS', '/apiapi/users/42', '/%61pi/users/42'],
];

/**
 * Paths under the prefix, for some of which there is no route.
 */
const GUARDED_PATHS = ['/api', '/api/', '/api//42', '/api/users', '/API/users/42', '/api/users//42', '/api/unknown/7'];

/**
 * A controller with one action, on the given route behind the given base route.
 */
function controllerOf(baseRoute: string | undefined, route: string | RegExp | undefined): AnyClass {
  @JsonController(baseRoute)
  class RouteController {
    @Get(route)
    answer(): unknown {
      return { answered: true };
    }
  }
  return RouteController;
}

describe.each(servers)('the routes behind a guard on the prefix, on %s', (_name, driver, create) => {
  /**
   * The statuses of the answers to a request for each path, without repeating them, to controllers that serve the route
   * behind each of the base routes.
   */
  async function statusesOf(
    baseRoutes: readonly (string | undefined)[],
    route: string | RegExp | undefined,
    requests: readonly { paths: readonly string[]; headers?: Record<string, string> }[],
  ): Promise<number[][]> {
    const server = await listen(
      create({
        routePrefix: '/api',
        controllers: baseRoutes.map(baseRoute => controllerOf(baseRoute, route)),
        middlewares: [guardMiddleware(driver)],
      }),
    );
    try {
      return await Promise.all(
        requests.map(async ({ paths, headers }) => {
          const responses = await Promise.all(paths.map(path => fetch(`${server.url}${path}`, { headers })));
          return [...new Set(responses.map(response => response.status))];
        }),
      );
    } finally {
      await server.close();
    }
  }

  const cases: [route: string | RegExp | undefined, path: string, baseRoutes: (string | undefined)[]][] = [
    ...ROUTES.map(([route, path]): [typeof route, string, (string | undefined)[]] => [
      route,
      path,
      [...NO_BASE_ROUTES, ...BASE_ROUTES],
    ]),
    ...UNSLASHED_ROUTES.map(([route, path]): [RegExp, string, string[]] => [route, path, BASE_ROUTES]),
  ];

  it.each(cases)(
    'serve %s only under the prefix, behind the guard, whatever the base route: %s',
    async (route, path, baseRoutes) => {
      const [denied, allowed, glued, gluedWithToken] = await statusesOf(baseRoutes, route, [
        { paths: [path, ...GUARDED_PATHS] },
        { paths: [path], headers: TOKEN },
        { paths: GLUED_PATHS },
        { paths: GLUED_PATHS, headers: TOKEN },
      ]);

      expect(denied).toEqual([401]);
      expect(allowed).toEqual([200]);
      expect(glued).toEqual([404]);
      expect(gluedWithToken).toEqual([404]);
    },
  );

  it.each(ROOT_ROUTES)(
    'answer only the paths with a slash after the prefix without a base route: %s',
    async (route, answered) => {
      const paths = [
        '/api',
        '/api/',
        '/api/users',
        '/api/users/',
        '/api/posts',
        '/API/users',
        '/api/42',
        ...GLUED_PATHS,
      ];
      const server = await listen(
        create({
          routePrefix: '/api',
          controllers: [controllerOf(undefined, route)],
          middlewares: [guardMiddleware(driver)],
        }),
      );
      try {
        const statuses = await Promise.all(
          paths.map(async path => (await fetch(`${server.url}${path}`, { headers: TOKEN })).status),
        );
        expect(paths.filter((_path, index) => statuses[index] === 200)).toEqual(answered);
        expect(statuses.filter(status => status !== 200 && status !== 404)).toEqual([]);
      } finally {
        await server.close();
      }
    },
  );

  it.each(UNSLASHED_ROUTES)('stop the server at startup without a base route: %s', route => {
    for (const baseRoute of NO_BASE_ROUTES) {
      expect(() => create({ routePrefix: '/api', controllers: [controllerOf(baseRoute, route)] })).toThrow(
        `The route ${String(route)} of RouteController.answer must start with '/', as `,
      );
    }
  });
});
