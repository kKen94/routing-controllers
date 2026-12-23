import type { IncomingMessage } from 'node:http';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { parseCookieHeader } from './cookie.util.js';
import { ownValue } from './own-value.util.js';
import { parsedBody, rawBody } from './request-body.util.js';

/**
 * Where the body parser and multer leave what they read: the request of the framework.
 */
interface ReadRequest {
  readonly body?: unknown;
  readonly files?: unknown;
}

/**
 * Where a framework has the other values of a request: the request of Express, or the context of Koa. The values are
 * read there one by one, since a getter may parse the query, or open a session.
 */
interface ValueSource {
  readonly params?: unknown;
  readonly query?: unknown;
  readonly session?: unknown;
}

/**
 * The value that a parameter decorator reads from a request, on both drivers. A named value is an own key of its
 * object: a name such as `constructor` reads nothing from the prototype of a JSON body, of a query or of a session.
 *
 * @param node - The request of Node.js, or the one of Express, which extends it.
 */
export function requestValue(
  node: IncomingMessage,
  request: ReadRequest,
  source: ValueSource,
  param: ParamMetadata,
): unknown {
  switch (param.type) {
    case 'body':
      return parsedBody(node, request.body, param);

    case 'custom-converter':
      return param.readsBody ? parsedBody(node, request.body, param) : undefined;

    case 'raw-body':
      return rawBody(node, param);

    case 'body-param':
      return ownValue(parsedBody(node, request.body, param), param.name);

    case 'param':
      return ownValue(source.params, param.name);

    case 'params':
      return source.params;

    case 'session-param':
      return ownValue(sessionOf(source), param.name);

    case 'session':
      return source.session;

    case 'query':
      return ownValue(source.query, param.name);

    case 'queries':
      return source.query;

    case 'header':
      return ownValue(node.headers, param.name?.toLowerCase());

    case 'headers':
      return node.headers;

    case 'file':
      return (ownValue(request.files, param.name) as unknown[] | undefined)?.[0];

    case 'files':
      return ownValue(request.files, param.name) ?? [];

    case 'cookie':
      if (node.headers.cookie === undefined) return undefined;
      return ownValue(parseCookieHeader(node.headers.cookie), param.name);

    case 'cookies':
      if (node.headers.cookie === undefined) return {};
      return parseCookieHeader(node.headers.cookie);

    default:
      // The request, the response, the context, its state and the user are read elsewhere.
      return undefined;
  }
}

/**
 * The session of a request, which a session middleware sets.
 */
function sessionOf({ session }: ValueSource): object {
  if (typeof session === 'object' && session !== null) return session;
  throw new TypeError(
    '@SessionParam() reads the session of the request, which no session middleware set: register one, such as ' +
      'express-session or koa-session, before the routes.',
  );
}
