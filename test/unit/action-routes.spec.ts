import * as fc from 'fast-check';
import { pathToRegexp } from 'path-to-regexp';
import {
  checkActionRoute,
  composeRoute,
  normalizeBaseRoute,
  prefixedBaseRoute,
  prefixMatcher,
} from '../../src/utils/route.util';

// The routers append the route of an action to the base route of its controller. In front of a route that starts with a
// slash, the base route loses its trailing slashes, as the routePrefix does; in front of any other route, the empty
// one or a regular expression that does not start with a slash, a base route that ends with slashes keeps one. It gets
// a leading slash when it has no slash but those at its end. Each form of a string route, with and without each of its
// optional parts, must be empty or start with a slash, or it would be glued to the base route, as '/users' and 'list'
// give '/userslist'; and the composed route must start with a slash too, a regular expression route as well, or it
// would be glued to the prefix. The string routes are read with the syntax of path-to-regexp 8.

/**
 * Base routes as the decorator of a controller gives them, each with what it becomes in front of a route that starts
 * with a slash, then in front of any other route.
 */
const NORMALIZED: [name: string, written: string | undefined, beforeSlash: string, beforeOther: string][] = [
  ['no base route', undefined, '', ''],
  ['the empty base route', '', '', ''],
  ['the root', '/', '', '/'],
  ['several slashes', '//', '', '/'],
  ['a path', '/users', '/users', '/users'],
  ['a path with a trailing slash', '/users/', '/users', '/users/'],
  ['a path with two trailing slashes', '/users//', '/users', '/users/'],
  ['a path with several trailing slashes', '/users///', '/users', '/users/'],
  ['a path without any slash', 'users', '/users', '/users'],
  ['a path without its leading slash, with a trailing one', 'users/', '/users', '/users/'],
  ['a path without its leading slash, with several trailing ones', 'users//', '/users', '/users/'],
  ['a nested path with a trailing slash', '/api/users/', '/api/users', '/api/users/'],
  ['a nested path without its leading slash', 'api/users', 'api/users', 'api/users'],
  ['a nested path without its leading slash, with a trailing one', 'api/users/', 'api/users', 'api/users/'],
  ['a parameter and a trailing slash', '/users/:id/', '/users/:id', '/users/:id/'],
  ['a parameter without any slash, with a trailing one', ':tenant/', '/:tenant', '/:tenant/'],
  ['an optional part and a trailing slash', '{/:tenant}/', '{/:tenant}', '{/:tenant}/'],
  ['an escaped trailing slash', '/users\\/', '/users', '/users/'],
  ['an escaped trailing slash after a plain one', '/users/\\/', '/users', '/users/'],
  ['an escaped slash alone', '\\/', '', '/'],
  ['an escaped backslash before a trailing slash', '/users\\\\/', '/users\\\\', '/users\\\\/'],
  ['an escaped backslash and an escaped trailing slash', '/users\\\\\\/', '/users\\\\', '/users\\\\/'],
  ['a slash in an optional part at the end', '/users{/}', '/users{/}', '/users{/}'],
];

/**
 * Regular expressions that start with a slash, each of their alternatives when they have several. A bar in a group or in
 * a character class, or an escaped one, starts no alternative. With the v flag, a class may hold other classes.
 */
const SLASHED_PATTERNS = [
  /^\/(\d+)$/,
  /\/list/,
  /^\/$/,
  /^\/+list$/,
  /^\/{2}list$/,
  /^\/list|^\/all$/,
  /\/list|\/all/,
  /^\/(?:list|all)$/,
  /^\/[|(]list$/,
  /^\/[\]|]list$/,
  /^\/\(list\|all$/,
  /^\/[[|(]list$/,
  /^\/(?:[)]|list)$/,
  /^\/][|]list$/,
  new RegExp('/list'),
  new RegExp('^\\/[[a-z]\\q{ab|cd}]+$', 'v'),
  new RegExp('^\\/[\\q{ab|cd}[a-z]]+|\\/[[[0-9]]\\q{a|b}]$', 'v'),
];

/**
 * Regular expressions that do not start with a slash, or not for certain: a request may leave it out, or one of the
 * alternatives has none, or it is in a group or a character class.
 */
const OTHER_PATTERNS = [
  /^(\d+)$/,
  /list/,
  /^$/,
  /^.+$/,
  /^\\\/list$/,
  /^\/?list$/,
  /^\/*list$/,
  /^\/{0,1}list$/,
  /^\/list|all$/,
  /^\/[[(]|all$/,
  /^\/]|all$/,
  /^(?:\/list|\/all)$/,
  /^[/]list$/,
  new RegExp('^\\/[[a-z]--[aeiou]]|[[a-z]\\q{ab|cd}]$', 'v'),
];

/**
 * Base routes with and without their leading and trailing slashes, which start with a slash once normalized, or are
 * empty.
 */
const BASE_ROUTES = [undefined, '', '/users', 'users', '/', '//', '/users/', '/users//', 'users/'];

describe('the base route in front of the route of an action', () => {
  it.each(NORMALIZED)(
    'loses its trailing slashes in front of a route that starts with a slash: %s',
    (_case, written, beforeSlash) => {
      for (const route of ['/', '/list', '{/:id}', ...SLASHED_PATTERNS]) {
        expect(normalizeBaseRoute(written, route)).toBe(beforeSlash);
      }
    },
  );

  it.each(NORMALIZED)(
    'keeps one of its trailing slashes in front of any other route: %s',
    (_case, written, _beforeSlash, beforeOther) => {
      for (const route of [undefined, '', ...OTHER_PATTERNS]) {
        expect(normalizeBaseRoute(written, route)).toBe(beforeOther);
      }
    },
  );
});

describe('the base route behind the prefixes of the class and of its ancestors', () => {
  class AdminController {}
  class UserController extends AdminController {}

  /** The prefixes as the decorators record them, that of the farthest ancestor first. */
  const prefixesOf = (...prefixes: string[]) => prefixes.map(prefix => ({ target: AdminController, prefix }));

  it.each([
    [['/admin'], '/users', '/admin/users'],
    // The same prefix, with and without its slashes.
    [['admin'], '/users', '/admin/users'],
    [['/admin/'], '/users', '/admin/users'],
    [['admin//'], '/users', '/admin/users'],
    [['/a/b'], '/users', '/a/b/users'],
    // The base route gets its leading slash, and keeps a trailing one.
    [['/admin'], 'users', '/admin/users'],
    [['/admin'], '/users/', '/admin/users/'],
    [['/admin'], 'users//', '/admin/users/'],
    [['/admin/'], '/', '/admin/'],
    [['/admin'], undefined, '/admin'],
    [['/admin'], '', '/admin'],
    // A prefix without a path adds nothing.
    [['/'], '/users', '/users'],
    [[''], 'users', '/users'],
    [['/', ''], undefined, ''],
    // The prefixes add up, in their order.
    [['/admin', '/billing'], '/invoices', '/admin/billing/invoices'],
    [['admin/', '/', 'billing/'], 'invoices', '/admin/billing/invoices'],
    // Route syntax, as in a base route.
    [['/tenants/:tenant'], '/users', '/tenants/:tenant/users'],
    [['{/:tenant}'], '/users', '{/:tenant}/users'],
  ])('puts the prefixes %j in front of the base route %j: %j', (prefixes, baseRoute, composed) => {
    expect(prefixedBaseRoute(prefixesOf(...prefixes), baseRoute, UserController)).toBe(composed);
  });

  it('leaves the base route as it is written without a prefix', () => {
    for (const baseRoute of [...BASE_ROUTES, 'api/users']) {
      expect(prefixedBaseRoute([], baseRoute, UserController)).toBe(baseRoute);
    }
  });

  it.each(['a/b', 'a/b/', '{:tenant}/users'])(
    "refuses the prefix '%s', which would be glued to what is in front of it, with the class that has it and the fix",
    prefix => {
      const written = prefix.replace(/\/$/, '');
      for (const prefixes of [prefixesOf(prefix), prefixesOf('/admin', prefix)]) {
        expect(() => prefixedBaseRoute(prefixes, '/users', UserController)).toThrow(
          new TypeError(`The route prefix '${written}' of AdminController must start with '/', as '/${written}'.`),
        );
      }
    },
  );

  it('refuses a base route behind a prefix that has a slash but not in front', () => {
    expect(() => prefixedBaseRoute(prefixesOf('/admin'), 'api/users', UserController)).toThrow(
      new TypeError("The base route 'api/users' of UserController must start with '/', as '/api/users'."),
    );
  });
});

describe('the route composed from the prefix, the base route and the route of an action', () => {
  it.each([
    // What composes to nothing is the root.
    ['', undefined, undefined, '/'],
    ['', '', '', '/'],
    ['', '/', undefined, '/'],
    ['', '//', '', '/'],
    ['', undefined, '/', '/'],
    ['', '/', '/', '/'],
    ['/api', undefined, undefined, '/api'],
    ['/api', '', '', '/api'],
    ['/api', '/', undefined, '/api/'],
    ['/api', '//', '', '/api/'],
    ['/api', undefined, '/', '/api/'],
    ['', '/users', undefined, '/users'],
    ['', '/users/', undefined, '/users/'],
    ['', '/users//', '', '/users/'],
    ['', 'users/', '', '/users/'],
    ['', '/users', '/', '/users/'],
    ['', '/users/', '/', '/users/'],
    ['/api', '/users/', undefined, '/api/users/'],
    ['/api', 'users//', '/list', '/api/users/list'],
    ['/api', '{/:tenant}/', '/list', '/api{/:tenant}/list'],
    ['', undefined, '{/:id}', '{/:id}'],
  ])(
    'puts the prefix %j and the base route %j in front of the string route %j: %j',
    (prefix, base, route, composed) => {
      expect(composeRoute(prefix, base, route)).toBe(composed);
    },
  );

  it.each([
    [/^\/(\d+)$/, '/users', ['/users/42', '/users/42/'], ['/users//42', '/users42', '/users/42/posts']],
    [/^\/(\d+)$/, '/users/', ['/users/42', '/users/42/'], ['/users//42', '/users42', '/users/42/posts']],
    [/^\/(\d+)$/, 'users//', ['/users/42', '/users/42/'], ['/users//42', '/users42', '/users/42/posts']],
    [/^(\d+)$/, '/users/', ['/users/42', '/users/42/'], ['/users//42', '/users42', '/users/42/posts']],
    [/^(\d+)$/, 'users//', ['/users/42', '/users/42/'], ['/users//42', '/users42', '/users/42/posts']],
    [/^(\d+)$/, '/', ['/42', '/42/'], ['//42', '/42/posts']],
    [/^(\d+)$/, '//', ['/42', '/42/'], ['//42', '/42/posts']],
    // An alternative without a slash is why the base route keeps its own.
    [/^\/all|(\d+)$/, '/users/', ['/users/42', '/users//all'], ['/users42', '/users/all']],
    // Under the prefix, but glued to the base route, as the expression is written.
    [/^-(\d+)$/, '/users', ['/users-42', '/users-42/'], ['/users/-42', '/users-42/posts']],
    // Each alternative loses the `^` at its start and the `$` at its end, as the whole pattern does.
    [/^\/me$|^\/(\d+)$/, '/users', ['/users/me', '/users/me/', '/users/42', '/users/42/'], ['/usersme', '/me', '/42']],
    [/^\/(?:me|\d+)$/, '/users', ['/users/me', '/users/me/', '/users/42', '/users/42/'], ['/usersme', '/42']],
    [/^me$|^(\d+)$/, '/users/', ['/users/me', '/users/me/', '/users/42', '/users/42/'], ['/usersme', '/42']],
    // The anchors inside a group stay: no path has another start there, and one that ends there has no slash after it.
    [/^(?:^\/me|\/all)$/, '/users', ['/users/all', '/users/all/'], ['/users/me', '/me']],
    // A bar after a group is at the top level again.
    [/^\/(?:me|(?:you|us))$|^\/all$/, '/users', ['/users/me', '/users/us/', '/users/all'], ['/users/me/all', '/all']],
    [/^\/(?:me$|all)$/, '/users', ['/users/me', '/users/all', '/users/all/'], ['/users/me/']],
    // An escaped `$` at the end is a character of the path, and the one after an escaped backslash is not.
    [/^\/price\$/, '/users', ['/users/price$', '/users/price$/'], ['/users/price', '/users/price/']],
    [/^\/price\$|^\/all$/, '/users', ['/users/price$', '/users/price$/', '/users/all/'], ['/users/price']],
    [/^\/back\\$/, '/users', ['/users/back\\', '/users/back\\/'], ['/users/back']],
    [new RegExp('^\\/[[a-z]\\q{ab|cd}]+$', 'v'), '/users/', ['/users/ab', '/users/ab/'], ['/users//ab', '/usersab']],
  ])('composes %s behind the base route %j', (route, baseRoute, answered, unanswered) => {
    for (const prefix of ['', '/api']) {
      const composed = composeRoute(prefix, baseRoute, route) as RegExp;
      expect(answered.filter(path => composed.test(`${prefix}${path}`))).toEqual(answered);
      expect(unanswered.filter(path => composed.test(`${prefix}${path}`))).toEqual([]);
    }
  });

  it('keeps a regular expression as written without a prefix or a base route, and behind `/` if it starts with a slash', () => {
    const route = /\/list$/i;
    for (const baseRoute of [undefined, '', '/', '//']) expect(composeRoute('', baseRoute, route)).toBe(route);
    // It has no anchor of its own at its start: the route is searched for anywhere in the path, as it is written.
    expect((composeRoute('', '/', route) as RegExp).test('/users/list')).toBe(true);
    expect((composeRoute('', '/users', route) as RegExp).test('/users/42/list')).toBe(false);
  });

  it('keeps the flags of a regular expression but g and y, whose state would pass from a request to the next', () => {
    for (const [prefix, baseRoute] of [
      ['', undefined],
      ['', '/users'],
      ['/api', undefined],
      ['/api', '/users'],
    ] as const) {
      expect((composeRoute(prefix, baseRoute, /^\/list$/dgimsuy) as RegExp).flags).toBe('dimsu');
    }
  });

  it('matches the prefix and the base route as plain text in front of a regular expression', () => {
    const composed = composeRoute('/v1.0', '/users.json', /^\/(\d+)$/) as RegExp;

    expect(composed.test('/v1.0/users.json/42')).toBe(true);
    expect(composed.test('/v1x0/users.json/42')).toBe(false);
    expect(composed.test('/v1.0/usersxjson/42')).toBe(false);
  });

  // Behind the prefix '/api', the global middlewares run for '/api' and for the paths under '/api/' only.
  it.each([
    ...SLASHED_PATTERNS,
    ...OTHER_PATTERNS,
    /.*/,
    /^(?:users|posts|42)$/,
    /^[a-z/]+$/i,
    /^\D+\d*$/,
    /^(?!\/).+$/,
  ])('never answers a path glued to the prefix with %s, whatever the base route', route => {
    const glued = ['/apiusers', '/apiusers/42', '/api42', '/apilist', '/api-users', '/apiapi/users/42', '/apiall'];
    for (const baseRoute of [...BASE_ROUTES, 'api/users', 'api/users/']) {
      const composed = composeRoute('/api', baseRoute, route) as RegExp;
      expect(glued.filter(path => composed.test(path))).toEqual([]);
    }
  });

  it('answers under the prefix what a pattern without a base route may match there', () => {
    expect((composeRoute('/api', undefined, /^.*$/) as RegExp).test('/api/users/42')).toBe(true);
    expect((composeRoute('/api', undefined, /^(?:\/users|users)$/) as RegExp).test('/api/users')).toBe(true);
    expect((composeRoute('/api', undefined, /^$/) as RegExp).test('/api')).toBe(true);
  });
});

describe('the check of the route of an action', () => {
  it.each([
    ['no route', undefined],
    ['the empty route, the base route itself', ''],
    ['a slash', '/'],
    ['a path', '/list'],
    ['an escaped slash', '\\/list'],
    ['an optional part that starts with a slash', '{/:id}'],
    ['sibling optional parts', '{/:a}{/:b}'],
    ['nested optional parts', '{/:a{/:b}}'],
    ['an optional part inside one', '{{/:a}}'],
    ['an empty optional part before a path', '{}/list'],
    ['an escaped brace in an optional part', '{/\\}x}'],
    ['a quoted name with a brace', '{/:"a}b"}'],
    ['a quoted wildcard name with an escaped quote', '{/*"a\\"}b"}'],
    ['an optional part never closed, which the router reports', '{/:id'],
    ['a quoted name never closed, which the router reports', '{/:"id}'],
  ])('accepts %s, after a base route with or without trailing slashes', (_case, route) => {
    for (const prefix of ['', '/api']) {
      for (const controllerRoute of [...BASE_ROUTES, '/users/:id/']) {
        expect(() => checkActionRoute(prefix, controllerRoute, route, 'UserController.get')).not.toThrow();
      }
    }
  });

  it('accepts a regular expression that starts with a slash, after a plain base route or none', () => {
    for (const prefix of ['', '/api']) {
      for (const controllerRoute of BASE_ROUTES) {
        expect(() => checkActionRoute(prefix, controllerRoute, /^\/list$/, 'UserController.get')).not.toThrow();
      }
    }
  });

  // A base route that ends with a slash gives no slash to such a route: in 0.x, `@Get('list')` after '/users/' answered
  // '/users/list', which its fix, `@Get('/list')`, still answers.
  it.each([
    ['a path', 'list'],
    ['a parameter', ':id'],
    ['a wildcard', '*path'],
    ['an escaped character', '\\{list'],
    ['an optional part without a slash', '{:id}'],
    ['a path after an optional part', '{/:a}b'],
    ['a path after an optional part inside one', '{{/:a}b}'],
    ['a path after an empty optional part', '{}list'],
    ['a path after an optional part with one inside it', '{/a{/b}/c}list'],
    ['a path after an optional part with a quoted name', '{/:"a}b"}list'],
    ['a path after an optional part with an escaped quote in a name', '{/*"a\\"}/b"}list'],
    ['a path after an optional part with a quote that opens no name', '{/a"b}list'],
  ])('refuses %s, naming the action and the fix, whatever the base route', (_case, route) => {
    for (const prefix of ['', '/api']) {
      for (const controllerRoute of [...BASE_ROUTES, 'api/users', 'api/users/']) {
        expect(() => checkActionRoute(prefix, controllerRoute, route, 'UserController.get')).toThrow(
          new TypeError(
            `The route '${route}' of UserController.get must start with '/', as '/${route}': the route of an action ` +
              'is appended to the base route of its controller as written, so that without its slash it would be ' +
              'glued to it.',
          ),
        );
      }
    }
  });

  it.each([
    ['the root', '/', undefined],
    ['the root, with a slash', '/', '/'],
    ['a base route of slashes only, with a path', '//', '/list'],
    ['a base route that starts with an optional part', '{/:tenant}', '/members'],
    ['a base route that starts with an optional part and ends with a slash', '{/:tenant}/', '/members'],
    ['an optional part under no base route', undefined, '{/:id}'],
    ['an optional part under an empty base route', '', '{/:id}'],
    ['an optional part under the root', '/', '{/:id}'],
  ])('accepts a composed route that starts with a slash: %s', (_case, controllerRoute, route) => {
    for (const prefix of ['', '/api']) {
      expect(() => checkActionRoute(prefix, controllerRoute, route, 'UserController.get')).not.toThrow();
    }
  });

  it.each([
    ['a base route with a slash but not in front', 'api/users', '/:id', 'api/users/:id'],
    ['the same base route, without a route', 'api/users', undefined, 'api/users'],
    ['the same base route with a trailing slash, which it loses', 'api/users/', '/:id', 'api/users/:id'],
    ['the same, without a route, in front of which it keeps the slash', 'api/users/', undefined, 'api/users/'],
    [
      'a base route that starts with an optional part without a slash',
      '{:tenant}/users',
      '/:id',
      '{:tenant}/users/:id',
    ],
  ])('refuses a composed route that does not start with a slash: %s', (_case, controllerRoute, route, composed) => {
    for (const prefix of ['', '/api']) {
      expect(() => checkActionRoute(prefix, controllerRoute, route, 'UserController.get')).toThrow(
        new TypeError(
          `The route '${composed}' of UserController.get must start with '/': give the base route of the controller ` +
            'and the route of the action their leading slash.',
        ),
      );
    }
  });
});

/**
 * Regular expressions that no request path matches in full, each with its fix: they start with something else than a
 * slash for certain, each of their alternatives when they have several. The fix gives each alternative its slash.
 */
const UNSLASHED_PATTERNS: [route: RegExp, fix: string][] = [
  [/^users$/, '/^\\/users$/'],
  [/^users$/i, '/^\\/users$/i'],
  [/^\d+$/, '/^\\/\\d+$/'],
  [/^\w+$/, '/^\\/\\w+$/'],
  [/^\s$/, '/^\\/\\s$/'],
  [/^\.well-known$/, '/^\\/\\.well-known$/'],
  [/^-(?<code>[a-z|/]+)$/, '/^\\/-(?<code>[a-z|/]+)$/'],
  [/^u{2}(?:a|\/b)$/, '/^\\/u{2}(?:a|\\/b)$/'],
  [/^users|^posts$/, '/^\\/users|^\\/posts$/'],
  [/^users$|^post(s|ed)$/i, '/^\\/users$|^\\/post(s|ed)$/i'],
  [new RegExp('^u[[a-z]\\q{ab|cd}]$', 'v'), '/^\\/u[[a-z]\\q{ab|cd}]$/v'],
];

/**
 * The same without a `^` in front of each alternative: they match in the middle of a path as they are written, and none
 * behind a prefix, in front of which they are anchored.
 */
const UNSLASHED_UNANCHORED_PATTERNS: [route: RegExp, fix: string][] = [
  [/users/, '/\\/users/'],
  [/\d+$/, '/\\/\\d+$/'],
  [/users|posts/, '/\\/users|\\/posts/'],
  [/^users|posts$/, '/^\\/users|\\/posts$/'],
  [/users|^posts$/, '/\\/users|^\\/posts$/'],
];

describe('the check of a regular expression route', () => {
  it.each([...SLASHED_PATTERNS, ...OTHER_PATTERNS, ...UNSLASHED_PATTERNS.map(([route]) => route)])(
    'accepts %s behind a base route that starts with a slash, or gets one',
    route => {
      for (const prefix of ['', '/api']) {
        for (const controllerRoute of ['/users', 'users', '/users/', '/users//', 'users/', '/api/users/']) {
          expect(() => checkActionRoute(prefix, controllerRoute, route, 'UserController.get')).not.toThrow();
        }
      }
    },
  );

  it.each([/^\/list$/, /^list$/, /^(?:\/list|list)$/, /.*/])(
    'refuses %s behind a base route with a slash but not in front, naming the action and the fix',
    route => {
      for (const prefix of ['', '/api']) {
        expect(() => checkActionRoute(prefix, 'api/users', route, 'UserController.get')).toThrow(
          new TypeError(
            "The base route 'api/users' of UserController.get must start with '/', as '/api/users': a regular " +
              'expression route matches the base route of its controller as plain text, and without its slash it ' +
              'would answer no request.',
          ),
        );
      }
    },
  );

  // With a slash in front too: the base route is plain text there, so that the server would start and the route answer
  // no request.
  it.each(['/users/:id', '/files/*path', '/users{/:id}', '{/:tenant}', '{/:tenant}/users', 'api/:tenant', '\\/users'])(
    'refuses a regular expression behind the base route %s, whose route syntax has no meaning there, naming the fixes',
    controllerRoute => {
      for (const prefix of ['', '/api']) {
        expect(() => checkActionRoute(prefix, controllerRoute, /^\/list$/, 'UserController.get')).toThrow(
          new TypeError(
            `The base route '${controllerRoute}' of UserController.get must be a plain path, such as '/users', unless ` +
              'the route of the action is a string: a regular expression route matches the base route of its ' +
              'controller as plain text, in which route syntax, such as a parameter or an optional part, has no ' +
              'meaning. Put a parameter in the expression, as a named group.',
          ),
        );
      }
    },
  );

  it('names fixes for such a base route that answer: a string route, and a parameter in the expression', () => {
    const string = pathToRegexp(composeRoute('', '{/:tenant}', '/list') as string).regexp;
    const expression = composeRoute('', '/users', /^\/(?<id>\d+)\/list$/) as RegExp;

    expect(() => checkActionRoute('', '{/:tenant}', '/list', 'UserController.get')).not.toThrow();
    expect(['/list', '/acme/list'].map(path => string.test(path))).toEqual([true, true]);
    expect(() => checkActionRoute('', '/users', /^\/(?<id>\d+)\/list$/, 'UserController.get')).not.toThrow();
    expect(expression.exec('/users/7/list')?.groups).toEqual({ id: '7' });
  });

  it.each(UNSLASHED_PATTERNS)('refuses %s without a base route, naming the action and the fix %s', (route, fix) => {
    for (const prefix of ['', '/api']) {
      for (const controllerRoute of [undefined, '']) {
        expect(() => checkActionRoute(prefix, controllerRoute, route, 'UserController.get')).toThrow(
          new TypeError(
            `The route ${String(route)} of UserController.get must start with '/', as ${fix}: every path has a slash ` +
              'at its start, and after the routePrefix, so that without its slash the route would answer no request.',
          ),
        );
      }
    }
  });

  it.each(UNSLASHED_UNANCHORED_PATTERNS)('refuses %s without a base route only behind a prefix: %s', (route, fix) => {
    expect(() => checkActionRoute('', undefined, route, 'UserController.get')).not.toThrow();
    expect(() => checkActionRoute('/api', undefined, route, 'UserController.get')).toThrow(
      new TypeError(
        `The route ${String(route)} of UserController.get must start with '/', as ${fix}: every path has a slash at ` +
          'its start, and after the routePrefix, so that without its slash the route would answer no request.',
      ),
    );
  });

  it.each([/^users|^posts$/, /^users|posts$/, /users|posts/])(
    'names a fix for %s that answers behind a prefix, each of its alternatives',
    route => {
      let message = '';
      try {
        checkActionRoute('/api', undefined, route, 'UserController.get');
      } catch (error) {
        message = (error as Error).message;
      }
      const [, source = '', flags] = /, as \/(.*)\/([a-z]*): /.exec(message) ?? [];
      const fix = new RegExp(source, flags);

      expect(() => checkActionRoute('/api', undefined, fix, 'UserController.get')).not.toThrow();
      const composed = composeRoute('/api', undefined, fix) as RegExp;
      expect(['/api/users', '/api/posts', '/apiusers'].map(path => composed.test(path))).toEqual([true, true, false]);
    },
  );

  it.each([
    ['a group', /^(?:users|posts)$/],
    ['a capturing group', /^(users)$/],
    ['a lookahead', /^(?=\/).+$/],
    ['a character class', /^[a-z]+$/],
    ['any character', /^.+$/],
    ['a class that a slash belongs to', /^\D+$/],
    ['another one', /^\W?users$/],
    ['a character code, here of the slash', /^\x2fusers$/],
    ['a word boundary', /^\busers$/],
    ['a slash that a request may leave out', /^\/?users$/],
    ['a character that a request may leave out', /^u?\/sers$/],
    ['a character that it may repeat or leave out', /^u*\/sers$/],
    ['a character that a quantifier lets out', /^u{0,2}\/sers$/],
    ['a surrogate pair that a request may leave out', /^😀?\/users$/u],
    ['an alternative that starts with a slash', /^users|^\/posts$/],
    ['nothing', /^$/],
    ['the target of `OPTIONS *`, which has no slash', /^\*$/],
  ])('accepts an expression that starts with %s, without a base route', (_case, route) => {
    for (const prefix of ['', '/api']) {
      expect(() => checkActionRoute(prefix, undefined, route, 'UserController.get')).not.toThrow();
    }
  });
});

/**
 * Regular expressions put together from parts that match a slash, that may, that never do, or that match nothing, with
 * and without quantifiers. The bar of the last part belongs to a class with the v flag, and starts an alternative
 * without a flag.
 */
const anyPattern = fc
  .tuple(
    fc.array(
      fc.tuple(
        fc.constantFrom(
          ...['\\/', 'users', '\\d', '\\D', '.', '[^x]', '[/-]', '(\\/|-)', '(?:\\/users)', '(?=\\/)', '(?!\\/)'],
          ...['(?<!\\/)', '\\b', '\\B', '^', '$', '|', '[[a-z]\\q{\\/users|x}]'],
        ),
        fc.constantFrom('', '', '?', '*', '+', '{0,2}'),
      ),
      { maxLength: 5 },
    ),
    fc.constantFrom('', 'i', 'm', 'u', 'v'),
  )
  .map(([parts, flags]) => regExpOf(parts.flat().join(''), flags))
  .filter(route => route !== undefined);

/**
 * The regular expression of a pattern, or undefined when its syntax is wrong, as that of `^*`.
 */
function regExpOf(source: string, flags: string): RegExp | undefined {
  try {
    return new RegExp(source, flags);
  } catch {
    return undefined;
  }
}

/**
 * Request paths that start with the prefix '/api', under it, glued to it or in another letter case, and other paths.
 */
const anyPath = fc
  .tuple(
    fc.constantFrom('/api', '/api', '/API', '/', '/users'),
    fc.array(fc.constantFrom('/', 'users', '/users', '-', '42', 'x', 'api'), { maxLength: 4 }),
  )
  .map(([start, parts]) => `${start}${parts.join('')}`);

/**
 * Base routes with and without a slash in front, and none half of the times: the pattern then follows the prefix.
 */
const anyBaseRoute = fc.option(fc.constantFrom(...BASE_ROUTES, 'users//', 'api/users', 'api/users/', '{/:tenant}'), {
  nil: undefined,
  freq: 2,
});

/**
 * String routes put together from parts of the syntax of path-to-regexp 8, some of them with a syntax error.
 */
const anyStringRoute = fc.option(
  fc
    .array(
      fc.constantFrom(
        ...['/', '/', '\\/', 'users', '-', '42', ':id', ':name', '*path', ':"a}b"'],
        ...['{', '}', '{/', '{/:page}', '{x}'],
      ),
      { maxLength: 4 },
    )
    .map(parts => parts.join('')),
  { nil: undefined },
);

/**
 * Paths glued to the prefix '/api', which the routes above answer when nothing but their text follows the prefix.
 */
const GLUED_PATHS = ['/apiusers', '/apix', '/api-', '/api42', '/apiusers/42', '/api-/x', '/apix-42'];

describe('any string route', () => {
  it('answers behind a prefix, when the check accepts it, no path glued to the prefix', () => {
    fc.assert(
      fc.property(anyStringRoute, anyStringRoute, (baseRoute, route) => {
        let expression: RegExp;
        try {
          checkActionRoute('/api', baseRoute, route, 'UserController.get');
          expression = pathToRegexp(composeRoute('/api', baseRoute, route) as string).regexp;
        } catch {
          // The check, or the router, stops the server at startup.
          return;
        }
        expect(GLUED_PATHS.filter(path => expression.test(path))).toEqual([]);
      }),
      { numRuns: 2000 },
    );
  });
});

describe('the global middlewares', () => {
  it('run without a prefix for every request, that of `OPTIONS *` too, whose target is no path', () => {
    const isUnderPrefix = prefixMatcher('', true);
    expect(['/', '/users', '*'].filter(isUnderPrefix)).toEqual(['/', '/users', '*']);
  });
});

describe('any regular expression route', () => {
  it('answers behind a prefix only the paths that the global middlewares of the prefix run for', () => {
    fc.assert(
      fc.property(anyPattern, anyBaseRoute, anyPath, (route, baseRoute, path) => {
        const composed = composeRoute('/api', baseRoute, route) as RegExp;
        const isGuarded = prefixMatcher('/api', !composed.ignoreCase);
        expect(composed.test(path) && !isGuarded(path)).toBe(false);
      }),
      { numRuns: 2000 },
    );
  });

  it('is stopped at startup only when no request would reach it', () => {
    fc.assert(
      fc.property(anyPattern, fc.constantFrom('', '/api'), anyBaseRoute, anyPath, (route, prefix, baseRoute, path) => {
        let isStopped = false;
        try {
          checkActionRoute(prefix, baseRoute, route, 'UserController.get');
        } catch {
          isStopped = true;
        }
        expect(isStopped && (composeRoute(prefix, baseRoute, route) as RegExp).test(path)).toBe(false);
      }),
      { numRuns: 2000 },
    );
  });
});
