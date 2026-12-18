import { checkActionRoute } from '../../src/utils/route.util';

// The routers append the route of an action to the base route of its controller as written: each form of the route,
// with and without each of its optional parts, must be empty or start with a slash, or it would be glued to the base
// route, as '/users' and 'list' give '/userslist'; the base route must not end with a slash, or the path would hold an
// empty segment, as '/users/' and '/list' give '/users//list'; and the composed route must start with a slash too. The
// routes are read with the syntax of path-to-regexp 8.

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
    ['a regular expression, which is composed apart', /^list$/],
  ])('accepts %s', (_case, route) => {
    for (const controllerRoute of [undefined, '', '/users', 'users']) {
      expect(() => checkActionRoute(controllerRoute, route, 'UserController.get')).not.toThrow();
    }
  });

  it.each([
    ['a path', 'list'],
    ['a parameter', ':id'],
    ['a wildcard', '*path'],
    ['an escaped character', '\\{list'],
    ['an optional part without a slash', '{:id}'],
    ['a path after an optional part', '{/:a}b'],
    ['a path after an optional part inside one', '{{/:a}b}'],
    ['a path after an empty optional part', '{}list'],
  ])('refuses %s, naming the action and the fix', (_case, route) => {
    for (const controllerRoute of [undefined, '', '/users', 'users', 'api/users']) {
      expect(() => checkActionRoute(controllerRoute, route, 'UserController.get')).toThrow(
        new TypeError(
          `The route '${route}' of UserController.get must start with '/', as '/${route}': the route of an action is ` +
            'appended to the base route of its controller as written, so that without its slash it would be glued to it.',
        ),
      );
    }
  });

  it.each([
    ['the base route itself, without a route', '/users/', undefined],
    ['the base route itself, with the empty route', '/users/', ''],
    ['the root, without a route', '/', undefined],
    ['a regular expression, which is composed apart', '/users/', /^\/list$/],
  ])('accepts a base route that ends with a slash for %s', (_case, controllerRoute, route) => {
    expect(() => checkActionRoute(controllerRoute, route, 'UserController.get')).not.toThrow();
  });

  it.each([
    ['a path after a base route that ends with a slash', '/users/', '/list', "the base route '/users'", '/list'],
    ['a path without its slash after such a base route', '/users/', 'list', "the base route '/users'", '/list'],
    ['an optional part after such a base route', '/users/', '{/:id}', "the base route '/users'", '{/:id}'],
    ['a path after the root', '/', '/list', 'no base route', '/list'],
    ['a path without its slash after the root', '/', 'list', 'no base route', '/list'],
    ['a slash after the root', '/', '/', 'no base route', '/'],
    ['a path after several slashes', '/users//', '/list', "the base route '/users'", '/list'],
    ['a path after a base route without its leading slash', 'users/', '/list', "the base route '/users'", '/list'],
    [
      'a path after a nested base route without its leading slash',
      'api/users/',
      'list',
      "the base route '/api/users'",
      '/list',
    ],
    ['a path after an optional part and a slash', '{/:tenant}/', '/list', "the base route '{/:tenant}'", '/list'],
  ])('refuses %s, naming the fix of the base route', (_case, controllerRoute, route, base, fixed) => {
    expect(() => checkActionRoute(controllerRoute, route, 'UserController.get')).toThrow(
      new TypeError(
        `The base route '${controllerRoute}' of the controller of UserController.get must not end with '/': give the ` +
          `controller ${base}, and the action the route '${fixed}'. The route of an action starts with a slash and is ` +
          'appended to the base route as written, so that the path would hold an empty segment, as ' +
          `'${controllerRoute}${fixed}'.`,
      ),
    );
  });

  it.each([
    ['the root', '/', undefined],
    ['a base route that starts with an optional part', '{/:tenant}', '/members'],
    ['an optional part under no base route', undefined, '{/:id}'],
    ['an optional part under an empty base route', '', '{/:id}'],
  ])('accepts a composed route that starts with a slash: %s', (_case, controllerRoute, route) => {
    expect(() => checkActionRoute(controllerRoute, route, 'UserController.get')).not.toThrow();
  });

  it.each([
    ['a base route with a slash but not in front', 'api/users', '/:id', 'api/users/:id'],
    ['the same base route, without a route', 'api/users', undefined, 'api/users'],
    [
      'a base route that starts with an optional part without a slash',
      '{:tenant}/users',
      '/:id',
      '{:tenant}/users/:id',
    ],
  ])('refuses a composed route that does not start with a slash: %s', (_case, controllerRoute, route, composed) => {
    expect(() => checkActionRoute(controllerRoute, route, 'UserController.get')).toThrow(
      new TypeError(
        `The route '${composed}' of UserController.get must start with '/': give the base route of the controller and ` +
          'the route of the action their leading slash.',
      ),
    );
  });
});
