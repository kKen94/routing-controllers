/**
 * Whether a value is a plain object, as JSON and the query parsers make them: with the prototype of an object literal,
 * or without any.
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * A copy of an object whose values are mapped. It has no prototype: a key such as `__proto__`, which the client may
 * send, is a plain key of the copy, as it is in the request.
 */
export function mapValues(source: object, map: (key: string, value: unknown) => unknown): Record<string, unknown> {
  const copy = Object.create(null) as Record<string, unknown>;
  for (const [key, value] of Object.entries(source)) copy[key] = map(key, value);
  return copy;
}
