import type { ParamType } from '../interfaces/param-type.type.js';

/**
 * The parameter types whose values the error responses leave out: the headers and the cookies carry credentials,
 * such as an Authorization header or a session cookie, and the session and the state carry the data of the server,
 * such as a password hash. A 400 that quoted them would hand them to the scripts of the page.
 */
const HIDDEN_VALUE_TYPES: ReadonlySet<ParamType> = new Set<ParamType>([
  'header',
  'headers',
  'cookie',
  'cookies',
  'session',
  'session-param',
  'state',
]);

/**
 * Whether the error responses leave out the values of the parameters of a type, and the messages that may quote them.
 */
export function hidesValues(type: ParamType): boolean {
  return HIDDEN_VALUE_TYPES.has(type);
}
