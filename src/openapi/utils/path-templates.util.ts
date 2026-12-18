/* Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import { parse, pathToRegexp, type Token } from 'path-to-regexp';

/**
 * A parameter of a path template.
 */
export interface PathTemplateParam {
  /** The name of the parameter. */
  readonly name: string;
  /** Whether the parameter is a wildcard, which matches one or more segments. */
  readonly wildcard: boolean;
}

/**
 * One OpenAPI path of a route.
 */
export interface PathTemplate {
  /** The path, such as '/users/{id}'. */
  readonly path: string;
  /** Its parameters, in the order of the path. */
  readonly params: readonly PathTemplateParam[];
}

/**
 * A path of a route, with the optional groups it takes.
 */
interface Variant extends PathTemplate {
  readonly groups: readonly Token[];
}

/**
 * The OpenAPI paths of a string route, which Express 5 and @koa/router 15 read with path-to-regexp 8: one path for each
 * combination of its optional parts that a request can bind, the route without them first. `/users{/:id}` gives
 * `/users` and `/users/{id}`, and the wildcard of `/files/*path` gives `/files/{path}`. A route that path-to-regexp 8
 * rejects, such as the `:id?` of earlier versions, throws its error, as the routers do.
 */
export function pathTemplates(route: string): PathTemplate[] {
  // The routers build the expression of the route, which rejects routes that parse alone accepts, such as '/:a:b'.
  pathToRegexp(route);
  const tokens = parse(route).tokens;
  const order = groupsOf(tokens);
  const variants = expand(tokens);
  // Paths that differ only in which groups give their parameters, such as /a/{b} and /a/{c} of '/a{/:b}{/:c}', match
  // the same requests, and the expression of the route binds each of them to the earliest groups: only that path is
  // kept. An empty group, such as '{}', gives the same path with and without it.
  const kept = variants.filter(
    variant =>
      !variants.some(other => shapeOf(other.path) === shapeOf(variant.path) && bindsBefore(other, variant, order)),
  );
  return kept.map(({ path, params }) => ({ path, params }));
}

function expand(tokens: readonly Token[]): Variant[] {
  return tokens.reduce<Variant[]>(
    (variants, token) =>
      variants.flatMap(variant =>
        partsOf(token).map(part => ({
          path: variant.path + part.path,
          params: [...variant.params, ...part.params],
          groups: [...variant.groups, ...part.groups],
        })),
      ),
    [{ path: '', params: [], groups: [] }],
  );
}

function partsOf(token: Token): Variant[] {
  switch (token.type) {
    case 'text':
      // Braces delimit the parameters of an OpenAPI path: literal ones, escaped in the route, are percent-encoded.
      return [{ path: token.value.replace(/\{/g, '%7B').replace(/\}/g, '%7D'), params: [], groups: [] }];
    case 'param':
    case 'wildcard':
      return [
        { path: `{${token.name}}`, params: [{ name: token.name, wildcard: token.type === 'wildcard' }], groups: [] },
      ];
    case 'group':
      return [
        { path: '', params: [], groups: [] },
        ...expand(token.tokens).map(part => ({ ...part, groups: [token, ...part.groups] })),
      ];
  }
}

/**
 * The optional groups of a route, in the order the expression of the route tries them.
 */
function groupsOf(tokens: readonly Token[]): Token[] {
  return tokens.flatMap(token => (token.type === 'group' ? [token, ...groupsOf(token.tokens)] : []));
}

/**
 * Whether the expression of the route binds a request of their shape to one variant rather than the other: its
 * optional groups are greedy, so the first group that one takes and the other does not decides.
 */
function bindsBefore(one: Variant, other: Variant, order: readonly Token[]): boolean {
  for (const group of order) {
    const inOne = one.groups.includes(group);
    if (inOne !== other.groups.includes(group)) return inOne;
  }
  return false;
}

/**
 * The path with its parameters unnamed: two paths of one shape match the same requests.
 */
function shapeOf(path: string): string {
  return path.replace(/\{[^}]*\}/g, '{}');
}
