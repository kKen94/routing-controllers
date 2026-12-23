import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { RoutePrefixMetadataArgs } from '../interfaces/metadata-args/route-prefix-metadata-args.interface.js';
import { nameOf } from './class-name.util.js';

/**
 * The characters a route prefix cannot hold: Express reads them as route syntax (parameters, wildcards, optional
 * parts), while the Koa driver matches the prefix of its global middlewares literally. A plain path behaves the same
 * on both drivers.
 */
const ROUTE_SYNTAX = /[:*?+()[\]{}!\\]/;

/**
 * The signs of the source of a regular expression that tell its alternatives apart: the brackets of a character class,
 * the parentheses of a group and the bar between two alternatives. An escaped character is none of them.
 */
const PATTERN_SIGNS = /\\.|[[\]()|]/g;

/**
 * The start of an alternative that begins with a slash, after an optional `^`. A slash that a request may leave out, as
 * in `\/?`, does not count.
 */
const LEADING_SLASH = /^\^?\\\/(?![?*]|\{0)/;

/**
 * The start of an alternative that begins for certain with another character than a slash, after an optional `^`: a
 * plain character, an escaped sign such as `\.`, a digit, a letter or a space, none of which a request may leave out.
 * The start of a group, of a character class or of any other pattern, such as `.` or `\D`, tells nothing: it may match
 * a slash. Nor does `\*`, the target of the requests `OPTIONS *`, the only ones that do not start with a slash.
 */
const LEADING_OTHER = /^\^?(?:[^\\^$.*+?()[\]{}|/]|\\[dws^$.+?()[\]{}|\\-])(?![?*]|\{0)/u;

/**
 * The `^` at the start of an alternative and the `$` at its end. After an odd number of backslashes, the `$` is a plain
 * character.
 */
const OUTER_ANCHORS = /^\^|(?<=(?<!\\)(?:\\\\)*)\$$/g;

/**
 * Finds the capturing groups of a regular expression source, as Express's router names them: a named group by its
 * name, the others by their position among the unnamed ones. Non-capturing groups and lookarounds are skipped.
 */
const CAPTURING_GROUP = /\((?:\?<(.*?)>)?(?!\?)/g;

/**
 * Normalizes the routePrefix option once, so that every route and every global middleware sees the same prefix: it
 * starts with a slash, never ends with one, and has no empty segments ('api/v1', 'app/' and '//app/' become '/api/v1',
 * '/app' and '/app'). An empty prefix, or one made only of slashes, means none.
 */
export function normalizeRoutePrefix(prefix: string | undefined): string {
  if (prefix === undefined) return '';
  if (ROUTE_SYNTAX.test(prefix)) {
    throw new TypeError(
      `The routePrefix '${prefix}' must be a plain path such as '/api/v1': it cannot hold route parameters, ` +
        'wildcards or patterns.',
    );
  }
  const segments = prefix.split('/').filter(segment => segment !== '');
  return segments.length === 0 ? '' : `/${segments.join('/')}`;
}

/**
 * Builds the test that tells whether a request path is under a normalized prefix: the prefix itself, or a path below
 * it. Letters are compared as the router compares them, with the same kind of regular expression that path-to-regexp
 * builds: in any case, unless the router is case-sensitive. A path that reaches a route under the prefix therefore
 * never skips the global middlewares of the prefix.
 */
export function prefixMatcher(prefix: string, caseSensitive: boolean): (path: string) => boolean {
  if (prefix === '') return () => true;
  const expression = new RegExp(`^${escapeRegExp(prefix)}(?:\\/|$)`, caseSensitive ? '' : 'i');
  return path => expression.test(path);
}

/**
 * The base route of a controller in front of the route of one of its actions, the same for the drivers, the action
 * metadata, the startup check and the OpenAPI document. In front of a route that starts with a slash, it loses its
 * trailing slashes, as the routePrefix does: '/users/' becomes '/users', and '/' the empty base route. Such a route is
 * any string route but the empty one, or a regular expression whose pattern starts with a slash, after an optional
 * `^`, in each of its alternatives. In front of any other route, a base route that ends with slashes keeps one:
 * '/users//' becomes '/users/', and '//' becomes '/'. The slash at the end may be escaped (`\/`), and the one that
 * stays is not. Then, a base route without any slash but those at its end gets a leading one: 'posts' becomes '/posts',
 * and 'posts/' '/posts/'.
 *
 * @param baseRoute - The base route of the controller, as its decorator gives it.
 * @param route - The route of the action.
 */
export function normalizeBaseRoute(baseRoute: string | undefined, route: string | RegExp | undefined): string {
  const written = baseRoute ?? '';
  const bare = withoutTrailingSlashes(written);
  const slashed = bare === '' || bare.includes('/') ? bare : `/${bare}`;
  const hasOwnSlash =
    route instanceof RegExp
      ? alternativesOf(route).every(alternative => LEADING_SLASH.test(alternative))
      : route !== undefined && route !== '';
  return hasOwnSlash || bare === written ? slashed : `${slashed}/`;
}

/**
 * The base route of a controller behind the prefixes that `@RoutePrefix()` gives to its class and to its ancestors, by
 * the rules of `normalizeBaseRoute`: a prefix loses its trailing slashes, as in front of a route that starts with a
 * slash, and gets a leading one when it has no other; the base route behind it gets its leading slash too, and keeps
 * a trailing one, which counts in front of the routes that do not start with a slash. A part that still lacks its
 * leading slash, such as 'api/admin', would be glued to the one before it, and stops the server. Without a prefix, the
 * base route stays as it is written.
 *
 * @param prefixes - The prefixes, that of the farthest ancestor first.
 * @param baseRoute - The base route of the controller, as its decorator gives it.
 * @param controller - The class of the controller.
 */
export function prefixedBaseRoute(
  prefixes: readonly RoutePrefixMetadataArgs[],
  baseRoute: string | undefined,
  controller: AnyClass,
): string | undefined {
  if (prefixes.length === 0) return baseRoute;
  return [
    ...prefixes.map(({ prefix, target }) => slashedPart(normalizeBaseRoute(prefix, '/'), 'route prefix', target)),
    slashedPart(normalizeBaseRoute(baseRoute, undefined), 'base route', controller),
  ].join('');
}

/**
 * A normalized part of a base route, checked for the slash that keeps it apart from the part before it.
 */
function slashedPart(part: string, kind: string, owner: AnyClass): string {
  if (startsWithSlash(part, 0)) return part;
  throw new TypeError(`The ${kind} '${part}' of ${nameOf(owner)} must start with '/', as '/${part}'.`);
}

/**
 * The route of an action behind the routePrefix and the base route of its controller, which `normalizeBaseRoute`
 * gives: the one that the drivers register and the OpenAPI document describes. A string route is appended as written.
 * One that composes to nothing, as the route of `@Get()` in a controller without a base route, is '/', the path that a
 * request to the root has. A regular expression route is composed into one expression, by `composeRegExpRoute`.
 *
 * @param prefix - The routePrefix, normalized by `normalizeRoutePrefix`, or '' for none.
 * @param controllerRoute - The base route of the controller, as its decorator gives it.
 * @param route - The route of the action.
 */
export function composeRoute(
  prefix: string,
  controllerRoute: string | undefined,
  route: string | RegExp | undefined,
): string | RegExp {
  const baseRoute = normalizeBaseRoute(controllerRoute, route);
  if (route instanceof RegExp) return composeRegExpRoute(prefix, baseRoute, route);
  const path = `${prefix}${baseRoute}${route ?? ''}`;
  return path === '' ? '/' : path;
}

/**
 * Composes a regular expression route into one expression with the prefix and the base route, which it matches as plain
 * text. The whole expression is anchored, in place of the `^` at the start of each alternative of the route and of the
 * `$` at its end, with an optional trailing slash as string routes have, and keeps the flags of the route. After the
 * prefix, a path must have a slash, or end: whatever the pattern of the route starts with, its expression never answers
 * a path glued to the prefix, such as '/apiusers' under '/api', where the global middlewares of the prefix do not run
 * (`prefixMatcher`). Without a prefix or a base route, the pattern is kept as written.
 *
 * The flags g and y are always dropped: with them, each match starts where the last one, for another request, ended, so
 * that the route would match one request and miss the next.
 */
function composeRegExpRoute(prefix: string, baseRoute: string, route: RegExp): RegExp {
  const flags = route.flags.replace(/[gy]/g, '');
  if (prefix === '' && baseRoute === '') return flags === route.flags ? route : new RegExp(route.source, flags);
  const pattern = alternativesOf(route)
    .map(alternative => alternative.replace(OUTER_ANCHORS, ''))
    .join('|');
  const start = prefix === '' ? '^' : `^${escapeRegExp(prefix)}(?=\\/|$)`;
  return new RegExp(`${start}${escapeRegExp(baseRoute)}(?:${pattern})\\/?$`, flags);
}

/**
 * Stops a route that would not answer the path its decorators spell, for lack of a slash. The route of an action starts
 * with a slash and is appended as written to the base route, which loses its trailing slashes (`normalizeBaseRoute`):
 * without its slash, the route would be glued to the base route, as '/userslist'. A route that still does not start
 * with a slash once composed, as any route of `@Controller('api/users')`, would answer no request, and be glued to the
 * routePrefix, as '/apiapi/users', where the global middlewares of the prefix never run. The empty route is the base
 * route itself. The slashes of a regular expression route are checked apart, by `checkRegExpRoute`.
 *
 * @param prefix - The routePrefix, normalized by `normalizeRoutePrefix`, or '' for none.
 * @param controllerRoute - The base route of the controller, as its decorator gives it.
 * @param route - The route of the action.
 * @param label - The controller and the method of the action, such as 'UserController.list'.
 */
export function checkActionRoute(
  prefix: string,
  controllerRoute: string | undefined,
  route: string | RegExp | undefined,
  label: string,
): void {
  const baseRoute = normalizeBaseRoute(controllerRoute, route);
  if (route instanceof RegExp) {
    checkRegExpRoute(prefix, baseRoute, route, label);
    return;
  }
  const actionRoute = route ?? '';
  const slashed = startsWithSlash(actionRoute, 0) ? actionRoute : `/${actionRoute}`;
  if (slashed !== actionRoute) {
    throw new TypeError(
      `The route '${actionRoute}' of ${label} must start with '/', as '${slashed}': the route of an action is ` +
        'appended to the base route of its controller as written, so that without its slash it would be glued to it.',
    );
  }
  const fullRoute = `${baseRoute}${actionRoute}`;
  if (!startsWithSlash(fullRoute, 0)) {
    throw new TypeError(
      `The route '${fullRoute}' of ${label} must start with '/': give the base route of the controller and the ` +
        'route of the action their leading slash.',
    );
  }
}

/**
 * Runs what reads a route with path-to-regexp 8, whose own errors name neither the action nor the syntax that takes the
 * place of the one that it refuses.
 *
 * @param route - The whole route, with its prefix.
 * @param label - The controller and the method of the action, such as 'UserController.list'.
 * @param read - What reads the route.
 */
export function readRoute<T>(route: string | RegExp, label: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw new TypeError(
      `The route '${String(route)}' of ${label} is not in the syntax of path-to-regexp 8, which Express 5 and ` +
        "@koa/router read: write an optional part as '{/:id}', a wildcard as '/*path', and a pattern, such as " +
        "'/:id(\\d+)', as a regular expression route.",
      { cause: error },
    );
  }
}

/**
 * Stops a regular expression route that no request can reach. The base route is plain text in front of the expression:
 * it must start with a slash, and route syntax, as in '/users/:id', has a meaning only in front of a string route.
 * Without a base route, each alternative of the pattern must be able to match a slash first: only a pattern that cannot
 * for certain, such as `/^users$/`, is stopped, and one that starts with a group or a character class is not. An
 * expression that has neither a prefix in front nor a `^` of its own is searched for anywhere in the path, and needs no
 * slash.
 */
function checkRegExpRoute(prefix: string, baseRoute: string, route: RegExp, label: string): void {
  if (ROUTE_SYNTAX.test(baseRoute)) {
    throw new TypeError(
      `The base route '${baseRoute}' of ${label} must be a plain path, such as '/users', unless the route of the ` +
        'action is a string: a regular expression route matches the base route of its controller as plain text, in ' +
        'which route syntax, such as a parameter or an optional part, has no meaning. Put a parameter in the ' +
        'expression, as a named group.',
    );
  }
  if (baseRoute !== '') {
    if (baseRoute.startsWith('/')) return;
    throw new TypeError(
      `The base route '${baseRoute}' of ${label} must start with '/', as '/${baseRoute}': a regular expression route ` +
        'matches the base route of its controller as plain text, and without its slash it would answer no request.',
    );
  }
  const alternatives = alternativesOf(route);
  const isAnchored = prefix !== '' || alternatives.every(alternative => alternative.startsWith('^'));
  if (isAnchored && alternatives.every(alternative => LEADING_OTHER.test(alternative))) {
    throw new TypeError(
      `The route ${String(route)} of ${label} must start with '/', as ${String(withLeadingSlash(route))}: every path ` +
        'has a slash at its start, and after the routePrefix, so that without its slash the route would answer no ' +
        'request.',
    );
  }
}

/**
 * A regular expression route with a slash in front of each of its alternatives, after their `^`.
 */
function withLeadingSlash(route: RegExp): RegExp {
  const slashed = alternativesOf(route).map(alternative => alternative.replace(/^\^?/, '$&\\/'));
  return new RegExp(slashed.join('|'), route.flags);
}

/**
 * The alternatives of a regular expression at the top level of its pattern: `^a|b(?:c|d)` has two, '^a' and
 * 'b(?:c|d)'. A pattern without a bar has one, the whole pattern. In a character class the signs are plain characters,
 * but for the brackets with the v flag, which lets a class hold others, as in `[[a-z]\q{ab|cd}]`.
 */
function alternativesOf(route: RegExp): string[] {
  const { source, flags } = route;
  const nestsClasses = flags.includes('v');
  const alternatives: string[] = [];
  let classes = 0;
  let groups = 0;
  let start = 0;
  for (const { 0: sign, index } of source.matchAll(PATTERN_SIGNS)) {
    const inClass = classes > 0;
    if (sign === '[' && (!inClass || nestsClasses)) classes++;
    else if (sign === ']' && inClass) classes--;
    else if (sign === '(' && !inClass) groups++;
    else if (sign === ')' && !inClass) groups--;
    else if (sign === '|' && !inClass && groups === 0) {
      alternatives.push(source.slice(start, index));
      start = index + 1;
    }
  }
  return [...alternatives, source.slice(start)];
}

/**
 * A base route without the slashes at its end. A slash after an odd number of backslashes is escaped, `\/`, and goes
 * with its backslash; after an even number, as in `\\/`, the backslashes escape each other and stay.
 */
function withoutTrailingSlashes(baseRoute: string): string {
  let end = baseRoute.length;
  while (baseRoute[end - 1] === '/') {
    let backslashes = 0;
    while (baseRoute[end - 2 - backslashes] === '\\') backslashes++;
    end -= backslashes % 2 === 1 ? 2 : 1;
  }
  return baseRoute.slice(0, end);
}

/**
 * Whether each form of a string route from `start` to the end of its optional part, or of the route, is empty or
 * starts with a slash, with and without each optional part: '/list', '{/:id}' and '{/:a}{/:b}' do, 'list' and '{:id}'
 * do not. An optional part in front needs both its own forms and those of what follows it, which a request may reach
 * without it. The route is read with the syntax of path-to-regexp 8, which both routers use; an optional part that is
 * never closed is an error of that syntax, which the router reports.
 */
function startsWithSlash(route: string, start: number): boolean {
  const char = route[start];
  if (char === undefined || char === '}' || char === '/') return true;
  // A backslash makes the next character plain text: '\/' is a slash.
  if (char === '\\') return route[start + 1] === '/';
  if (char !== '{') return false;
  const end = optionalPartEnd(route, start);
  return end === undefined || (startsWithSlash(route, start + 1) && startsWithSlash(route, end + 1));
}

/**
 * The index of the brace that closes the optional part opened at `open`, in the syntax of path-to-regexp 8: a
 * backslash escapes the next character, and the quoted name of a parameter, as in `:"a}b"`, holds any character.
 */
function optionalPartEnd(route: string, open: number): number | undefined {
  let depth = 0;
  for (let index = open; index < route.length; index++) {
    const char = route[index];
    if (char === '\\') {
      index++;
    } else if ((char === ':' || char === '*') && route[index + 1] === '"') {
      index = quotedNameEnd(route, index + 1);
    } else if (char === '{') {
      depth++;
    } else if (char === '}' && --depth === 0) {
      return index;
    }
  }
  return undefined;
}

/**
 * The index of the quote that closes the quoted name of a parameter opened at `open`, past its escaped characters, or
 * the end of the route.
 */
function quotedNameEnd(route: string, open: number): number {
  for (let index = open + 1; index < route.length; index++) {
    if (route[index] === '\\') index++;
    else if (route[index] === '"') return index;
  }
  return route.length;
}

/**
 * Names the parameters of a regular expression route as Express's router does, so that both drivers give
 * `@Param()` the same keys: a named group by its name, the other groups by their index among the unnamed ones ('0',
 * '1' and so on).
 */
export function regExpParamNames(route: RegExp): string[] {
  const names: string[] = [];
  let unnamed = 0;
  for (const match of route.source.matchAll(CAPTURING_GROUP)) {
    names.push(match[1] ?? String(unnamed++));
  }
  return names;
}

/**
 * Builds the parameters of a request matched by a regular expression route from its captures, decoded as the
 * routers decode the parameters of string routes. The captures are valid percent-encoding, which `areDecodable`
 * checks first.
 */
export function regExpParams(
  names: readonly string[],
  captures: readonly (string | undefined)[],
): Record<string, string> {
  const params: Record<string, string> = {};
  names.forEach((name, index) => {
    const value = captures[index];
    if (value !== undefined) params[name] = decodeURIComponent(value);
  });
  return params;
}

/**
 * Whether every capture of a matched route is valid percent-encoding, as the router of Express requires of the
 * parameters, of string and regular expression routes alike. Captures of optional parts that matched nothing are
 * left out.
 */
export function areDecodable(captures: readonly (string | undefined)[]): boolean {
  try {
    for (const capture of captures) if (capture !== undefined) decodeURIComponent(capture);
    return true;
  } catch {
    return false;
  }
}

/**
 * The error of a route parameter that is not valid percent-encoding, as the router of Express raises it: a URIError
 * with the status 400. Its message, which the client never sees, does not quote the value.
 */
export function undecodableParamError(): URIError {
  return Object.assign(new URIError('Failed to decode a parameter of the route.'), { status: 400 });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}
