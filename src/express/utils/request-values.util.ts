import type { Request } from 'express';
import type { ParamMetadata } from '../../metadata/param-metadata.js';
import { parseCookieHeader } from '../../utils/cookie.util.js';
import { ownValue } from '../../utils/own-value.util.js';
import { parsedBody, rawBody } from '../../utils/request-body.util.js';

/**
 * The value that a parameter decorator reads from an Express request. A named value is an own key of its object: a
 * name such as `constructor` reads nothing from the prototype of a JSON body, of an extended query or of a session.
 */
export function requestValue(request: Request, param: ParamMetadata): unknown {
  switch (param.type) {
    case 'body':
      return parsedBody(request, request.body, param.decorator);

    case 'custom-converter':
      return param.readsBody ? parsedBody(request, request.body, param.decorator) : undefined;

    case 'raw-body':
      return rawBody(request, param.decorator);

    case 'body-param':
      return ownValue(parsedBody(request, request.body, param.decorator), param.name);

    case 'param':
      return ownValue(request.params, param.name);

    case 'params':
      return request.params;

    case 'session-param':
      return ownValue(sessionOf(request), param.name);

    case 'session':
      return (request as Request & { session?: unknown }).session;

    case 'query':
      return ownValue(request.query, param.name);

    case 'queries':
      return request.query;

    case 'header':
      return ownValue(request.headers, param.name?.toLowerCase());

    case 'headers':
      return request.headers;

    case 'file':
      return (ownValue(uploadedFiles(request), param.name) as unknown[] | undefined)?.[0];

    case 'files':
      return ownValue(uploadedFiles(request), param.name) ?? [];

    case 'cookie':
      if (request.headers.cookie === undefined) return undefined;
      return ownValue(parseCookieHeader(request.headers.cookie), param.name);

    case 'cookies':
      if (request.headers.cookie === undefined) return {};
      return parseCookieHeader(request.headers.cookie);

    default:
      // The startup check rejects @State() on Express; the request, the response and the user are read elsewhere.
      return undefined;
  }
}

/**
 * The session of a request, which a session middleware such as express-session sets.
 */
function sessionOf(request: Request): Record<string, unknown> {
  const session: unknown = (request as Request & { session?: unknown }).session;
  if (typeof session !== 'object' || session === null) {
    throw new TypeError(
      '@SessionParam() reads the session of the request, which no session middleware set: register one, such as ' +
        'express-session, before the routes.',
    );
  }
  return session as Record<string, unknown>;
}

/**
 * The files multer received, by field.
 */
function uploadedFiles(request: object): Record<string, unknown[] | undefined> | undefined {
  return (request as { files?: Record<string, unknown[] | undefined> }).files;
}
