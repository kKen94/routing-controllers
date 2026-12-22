import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import type { AnyClass } from '../../src/index';
import { drivers, ServerFactory, strictServers } from '../utilities/drivers';
import { listen } from '../utilities/listen';

// A default router answers a string route with a trailing slash in the request and without it, whether the route is
// written with one or not, and a strict router only as the route is written. Express and Koa answer the same requests,
// on either kind of router. A strict router does not change a regular expression route: it accepts a trailing slash
// when the prefix or a base route is in front of it, and follows its pattern alone otherwise. The tables of the README
// on base routes and on strict routers hold what the tests below expect.

type RoutedServer = [name: string, kind: 'default' | 'strict', create: ServerFactory];

const servers: RoutedServer[] = [
  ...drivers.map(([driver, create]): RoutedServer => [`${driver} with its default router`, 'default', create]),
  ...strictServers.map(([name, , create]): RoutedServer => [name, 'strict', create]),
];

/**
 * The paths that the tests request, under the prefix of the server.
 */
const PATHS = [
  ...[
    '/',
    '//',
    '/42',
    '/42/',
    '//42',
    '/list',
    '/list/',
    '/users',
    '/users/',
    '/users//',
    '/users/list',
    '/users/list/',
  ],
  ...['/users/list//', '/users//list', '/userslist', '/users/42', '/users/42/', '/users//42', '/users//42/'],
  ...['/users42', '/users-42'],
];

// Two routes that only their trailing slash tells apart.
@JsonController('/users')
class TwoFormsController {
  @Get()
  empty(): unknown {
    return { route: '' };
  }

  @Get('/')
  slash(): unknown {
    return { route: '/' };
  }
}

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

describe.each(servers)('the routes on %s', (_name, kind, create) => {
  /**
   * The paths that an action answers with a 200, among those of the tests and the prefix itself, without the prefix in
   * front of them. The server answers the others with a 404.
   */
  async function answersOf(
    prefix: string,
    baseRoute: string | undefined,
    route: string | RegExp | undefined,
  ): Promise<string[]> {
    const server = await listen(create({ routePrefix: prefix, controllers: [controllerOf(baseRoute, route)] }));
    try {
      const paths = prefix === '' ? PATHS : ['', ...PATHS];
      const statuses = await Promise.all(
        paths.map(async path => (await fetch(`${server.url}${prefix}${path}`)).status),
      );
      expect(statuses.filter(status => status !== 200 && status !== 404)).toEqual([]);
      return paths.filter((_path, index) => statuses[index] === 200);
    } finally {
      await server.close();
    }
  }

  // Without a prefix, the path of a request to the root is '/', however it is written. A default router accepts one more
  // slash there too.
  it.each([
    [undefined, undefined],
    ['', ''],
    ['/', undefined],
    ['//', undefined],
    [undefined, '/'],
    ['/', '/'],
  ])('answer the root for the base route %j and the route %j', async (baseRoute, route) => {
    expect(await answersOf('', baseRoute, route)).toEqual({ default: ['/', '//'], strict: ['/'] }[kind]);
  });

  // Under a prefix, the root is the prefix itself, with the slash that the base route or the route has.
  it.each([
    [undefined, undefined, { default: ['', '/'], strict: [''] }],
    ['', '', { default: ['', '/'], strict: [''] }],
    ['/', undefined, { default: ['', '/'], strict: ['/'] }],
    ['//', undefined, { default: ['', '/'], strict: ['/'] }],
    [undefined, '/', { default: ['', '/'], strict: ['/'] }],
    ['/', '/', { default: ['', '/'], strict: ['/'] }],
  ])('answer the prefix for the base route %j and the route %j', async (baseRoute, route, answered) => {
    expect(await answersOf('/api', baseRoute, route)).toEqual(answered[kind]);
  });

  it.each([
    // The empty route is the base route itself, which keeps one of its trailing slashes.
    ['/users', undefined, { default: ['/users', '/users/'], strict: ['/users'] }],
    ['/users/', undefined, { default: ['/users', '/users/'], strict: ['/users/'] }],
    ['/users//', undefined, { default: ['/users', '/users/'], strict: ['/users/'] }],
    ['users', '', { default: ['/users', '/users/'], strict: ['/users'] }],
    ['users/', '', { default: ['/users', '/users/'], strict: ['/users/'] }],
    // Any other string route has its own slash, and the base route loses those at its end.
    ['/users', '/', { default: ['/users', '/users/'], strict: ['/users/'] }],
    ['/users/', '/', { default: ['/users', '/users/'], strict: ['/users/'] }],
    ['/users//', '/', { default: ['/users', '/users/'], strict: ['/users/'] }],
    ['/users', '/list', { default: ['/users/list', '/users/list/'], strict: ['/users/list'] }],
    ['users', '/list', { default: ['/users/list', '/users/list/'], strict: ['/users/list'] }],
    ['/users/', '/list', { default: ['/users/list', '/users/list/'], strict: ['/users/list'] }],
    ['users/', '/list', { default: ['/users/list', '/users/list/'], strict: ['/users/list'] }],
    ['/users//', '/list', { default: ['/users/list', '/users/list/'], strict: ['/users/list'] }],
    ['/users/', '/list/', { default: ['/users/list', '/users/list/'], strict: ['/users/list/'] }],
    [undefined, '/list', { default: ['/list', '/list/'], strict: ['/list'] }],
    ['/', '/list', { default: ['/list', '/list/'], strict: ['/list'] }],
    ['//', '/list', { default: ['/list', '/list/'], strict: ['/list'] }],
    // An optional part that the request leaves out leaves the base route, without a slash of its own.
    [
      '/users/',
      '{/:id}',
      {
        default: ['/users', '/users/', '/users/list', '/users/list/', '/users/42', '/users/42/'],
        strict: ['/users', '/users/list', '/users/42'],
      },
    ],
  ])('answer the base route %j and the string route %j', async (baseRoute, route, answered) => {
    for (const prefix of ['', '/api']) {
      expect(await answersOf(prefix, baseRoute, route)).toEqual(answered[kind]);
    }
  });

  // A default router drops every slash at the end of the route.
  it.each([
    ['/list//', { default: ['/users/list', '/users/list/'], strict: ['/users/list//'] }],
    ['//', { default: ['/users', '/users/'], strict: ['/users//'] }],
  ])('answer the string route %j, which ends with several slashes', async (route, answered) => {
    for (const prefix of ['', '/api']) {
      expect(await answersOf(prefix, '/users', route)).toEqual(answered[kind]);
    }
  });

  it('answer the string route "//" under no base route', async () => {
    expect(await answersOf('', undefined, '//')).toEqual({ default: ['/'], strict: ['//'] }[kind]);
    expect(await answersOf('/api', undefined, '//')).toEqual({ default: ['', '/'], strict: ['//'] }[kind]);
  });

  // The path of a request to the root is '/', and a route that leaves its optional part out is empty: a strict router
  // answers the prefix for it, and nothing without a prefix.
  it('answer an optional part under no base route, and the path without it as the router does', async () => {
    const answered = {
      default: ['/', '/42', '/42/', '/list', '/list/', '/users', '/users/', '/userslist', '/users42', '/users-42'],
      strict: ['/42', '/list', '/users', '/userslist', '/users42', '/users-42'],
    }[kind];

    expect(await answersOf('', undefined, '{/:id}')).toEqual(answered);
    expect(await answersOf('/api', undefined, '{/:id}')).toEqual(['', ...answered]);
  });

  // A default router gives both paths to the first action, and a strict one each path to its own action.
  it('give the paths with and without a trailing slash to the actions that the router tells apart', async () => {
    const answered = {
      default: [{ route: '' }, { route: '' }],
      strict: [{ route: '' }, { route: '/' }],
    }[kind];
    const server = await listen(create({ controllers: [TwoFormsController] }));
    try {
      const answers = ['/users', '/users/'].map(async path => (await fetch(`${server.url}${path}`)).json());
      expect(await Promise.all(answers)).toEqual(answered);
    } finally {
      await server.close();
    }
  });

  it.each([
    // A pattern that starts with a slash comes after the base route without its trailing slashes.
    ['/users', /^\/(\d+)$/, ['/users/42', '/users/42/']],
    ['users', /^\/(\d+)$/, ['/users/42', '/users/42/']],
    ['/users/', /^\/(\d+)$/, ['/users/42', '/users/42/']],
    ['/users//', /^\/(\d+)$/, ['/users/42', '/users/42/']],
    ['users/', /^\/(\d+)$/, ['/users/42', '/users/42/']],
    // Any other one comes after the base route with one of its trailing slashes, if it has any.
    ['/users', /^(\d+)$/, ['/users42']],
    ['users', /^(\d+)$/, ['/users42']],
    ['/users', /^-(\d+)$/, ['/users-42']],
    ['/users/', /^(\d+)$/, ['/users/42', '/users/42/']],
    ['/users//', /^(\d+)$/, ['/users/42', '/users/42/']],
    ['users/', /^(\d+)$/, ['/users/42', '/users/42/']],
    ['/', /^(\d+)$/, ['/42', '/42/']],
    ['//', /^(\d+)$/, ['/42', '/42/']],
    // A group and an optional slash do not start with a slash for certain.
    ['/users/', /^(?:list|\d+)$/, ['/users/list', '/users/list/', '/users/42', '/users/42/']],
    ['/users/', /^\/?(\d+)$/, ['/users/42', '/users/42/', '/users//42', '/users//42/']],
    // Each alternative of a pattern matches the whole path behind the base route, as a group of them does.
    ['/users', /^\/list$|^\/(\d+)$/, ['/users/list', '/users/list/', '/users/42', '/users/42/']],
    ['/users', /^\/(?:list|\d+)$/, ['/users/list', '/users/list/', '/users/42', '/users/42/']],
    // The bar of a character class of the v flag starts no alternative, after a nested class either.
    ['/users/', new RegExp('^\\/[[a-z]\\q{ab|cd}]+$', 'v'), ['/users/list', '/users/list/']],
  ])('answer the base route %j and the regular expression route %s', async (baseRoute, route, answered) => {
    for (const prefix of ['', '/api']) {
      expect(await answersOf(prefix, baseRoute, route)).toEqual(answered);
    }
  });

  it.each([undefined, '', '/', '//'])(
    'answer a regular expression that starts with a slash under the root %j as written, or under the prefix',
    async baseRoute => {
      expect(await answersOf('', baseRoute, /^\/(\d+)$/)).toEqual(['/42']);
      expect(await answersOf('/api', baseRoute, /^\/(\d+)$/)).toEqual(['/42', '/42/']);
    },
  );

  it('answer each alternative of a regular expression, without a prefix as written and under it', async () => {
    expect(await answersOf('', undefined, /^\/list$|^\/(\d+)$/)).toEqual(['/42', '/list']);
    expect(await answersOf('/api', undefined, /^\/list$|^\/(\d+)$/)).toEqual(['/42', '/42/', '/list', '/list/']);
  });

  // Every path has a slash there, which the expression does not match.
  it.each([undefined, ''])(
    'answer nothing for a regular expression without a slash under no base route: %j',
    async baseRoute => {
      expect(await answersOf('', baseRoute, /^(\d+)$/)).toEqual([]);
      expect(await answersOf('/api', baseRoute, /^(\d+)$/)).toEqual([]);
    },
  );
});
