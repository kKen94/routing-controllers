import type { ParamType } from '../interfaces/param-type.type.js';

/**
 * The parameter types whose values the server stored: those of the session, and of the state of Koa.
 */
const STORED_VALUE_TYPES: ReadonlySet<ParamType> = new Set<ParamType>(['session', 'session-param', 'state']);

/**
 * Whether the server stored the value of a parameter of this type. A string among such values is a string, never the
 * JSON of something else.
 */
export function isStoredValue(type: ParamType): boolean {
  return STORED_VALUE_TYPES.has(type);
}
