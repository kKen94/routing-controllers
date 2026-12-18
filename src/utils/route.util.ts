/**
 * The characters a route prefix cannot hold: Express reads them as route syntax (parameters, wildcards, optional
 * parts), while the Koa driver matches the prefix of its global middlewares literally. A plain path behaves the same
 * on both drivers.
 */
const ROUTE_SYNTAX = /[:*?+()[\]{}!\\]/;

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
 * Gives a base route without any slash a leading one, as routing-controllers always did: 'posts' becomes '/posts'.
 */
export function withLeadingSlash(baseRoute: string): string {
  return baseRoute.length > 0 && !baseRoute.includes('/') ? `/${baseRoute}` : baseRoute;
}

/**
 * Stops a string route that would not answer the path its decorators spell. The route of an action starts with a slash
 * and is appended to the base route as written: without it, it would be glued to the base route, as '/userslist', and
 * after a base route that ends with one, the path would hold an empty segment, as '/users//list'. A route that still
 * does not start with a slash once composed, as any route of `@Controller('api/users')`, would answer no request, and
 * be glued to the routePrefix, as '/apiapi/users', where the global middlewares of the prefix never run. The empty
 * route is the base route itself, and a regular expression route is composed apart.
 *
 * @param controllerRoute - The base route of the controller, as its decorator gives it.
 * @param route - The route of the action.
 * @param label - The controller and the method of the action, such as 'UserController.list'.
 */
export function checkActionRoute(
  controllerRoute: string | undefined,
  route: string | RegExp | undefined,
  label: string,
): void {
  if (route instanceof RegExp) return;
  const baseRoute = withLeadingSlash(controllerRoute ?? '');
  const actionRoute = route ?? '';
  const slashed = startsWithSlash(actionRoute, 0) ? actionRoute : `/${actionRoute}`;
  if (actionRoute !== '' && baseRoute.endsWith('/')) {
    const trimmed = withoutTrailingSlashes(baseRoute);
    const fixed = startsWithSlash(trimmed, 0) ? trimmed : `/${trimmed}`;
    throw new TypeError(
      `The base route '${baseRoute}' of the controller of ${label} must not end with '/': give the controller ` +
        `${fixed === '' ? 'no base route' : `the base route '${fixed}'`}, and the action the route '${slashed}'. ` +
        'The route of an action starts with a slash and is appended to the base route as written, so that the path ' +
        `would hold an empty segment, as '${baseRoute}${slashed}'.`,
    );
  }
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
 * A base route without the slashes at its end: '/users/' becomes '/users', and '/' the empty base route.
 */
function withoutTrailingSlashes(baseRoute: string): string {
  let end = baseRoute.length;
  while (end > 0 && baseRoute[end - 1] === '/') end--;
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
 * Puts a literal path in front of a route. A string route is appended as written. A regular expression route is
 * composed into one new expression: its own anchors are dropped, its flags are kept (except g and y, whose state
 * would carry over between requests), and the whole route is anchored, with an optional trailing slash as string
 * routes have. Without a path in front, a regular expression route is kept as written, without the g and y flags.
 */
export function prependRoute(path: string, route: string | RegExp): string | RegExp {
  if (typeof route === 'string') return `${path}${route}`;
  if (path === '') return withoutStatefulFlags(route);
  let source = route.source;
  if (source.startsWith('^')) source = source.slice(1);
  if (source.endsWith('$') && !source.endsWith('\\$')) source = source.slice(0, -1);
  return new RegExp(`^${escapeRegExp(path)}(?:${source})\\/?$`, statelessFlags(route));
}

/**
 * A regular expression route without the g and y flags: with them, each match starts where the last one, for another
 * request, ended, so that the route would match one request and miss the next.
 */
function withoutStatefulFlags(route: RegExp): RegExp {
  const flags = statelessFlags(route);
  return flags === route.flags ? route : new RegExp(route.source, flags);
}

function statelessFlags(route: RegExp): string {
  return route.flags.replace(/[gy]/g, '');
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
