import type { ParamType } from '../interfaces/param-type.type.js';

/**
 * The parameter types whose value is an object of strings, one per name, which the framework gives even when the request
 * has nothing for it, such as `{}` for a request without a query string.
 */
const STRING_MAP_TYPES: ReadonlySet<ParamType> = new Set<ParamType>(['queries', 'headers', 'params', 'cookies']);

/**
 * Whether the parameters of a type take an object of strings. A class that describes it has each string converted to
 * the type of its property before the instance is built, and an object without keys is a missing value.
 */
export function isStringMap(type: ParamType): boolean {
  return STRING_MAP_TYPES.has(type);
}
