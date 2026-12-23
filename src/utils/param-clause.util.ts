import type { ParamMetadata } from '../metadata/param-metadata.js';

/**
 * A clause about a parameter for the error messages, such as 'Query parameter "limit" is required' or 'Cookies are
 * invalid'. The names come from the decorators, never from the request, and the request itself is never quoted: the
 * messages reach the clients and the logs.
 */
export function paramClause(param: ParamMetadata, predicate: string): string {
  const { name } = param;
  const named = (label: string): string => (name === undefined ? label : `${label} "${name}"`);

  switch (param.type) {
    case 'param':
      return `${named('Parameter')} is ${predicate}`;
    case 'body':
    case 'raw-body':
      return `Request body is ${predicate}`;
    case 'body-param':
      return `${named('Body parameter')} is ${predicate}`;
    case 'query':
      return `${named('Query parameter')} is ${predicate}`;
    case 'header':
      return `${named('Header')} is ${predicate}`;
    case 'cookie':
      return `${named('Cookie')} is ${predicate}`;
    case 'file':
      return `${named('Uploaded file')} is ${predicate}`;
    case 'files':
      return `${named('Uploaded files')} are ${predicate}`;
    case 'session':
      return `Session is ${predicate}`;
    case 'session-param':
      return `${named('Session property')} is ${predicate}`;
    case 'state':
      return `${named('State')} is ${predicate}`;
    case 'queries':
      return `Query string is ${predicate}`;
    case 'headers':
      return `Request headers are ${predicate}`;
    case 'params':
      return `Route parameters are ${predicate}`;
    case 'cookies':
      return `Cookies are ${predicate}`;
    default:
      // The parameters of custom decorators have no name: the index tells which one it is.
      return `Parameter ${String(param.index)} is ${predicate}`;
  }
}
