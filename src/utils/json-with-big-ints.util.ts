/**
 * The JSON of the body of an error, where a `bigint` is its decimal text, as in the results: `JSON.stringify()` throws
 * for one, and the errors of a validation hold the values that failed. Undefined for a value that JSON leaves out.
 *
 * @throws TypeError for a body that JSON cannot write, such as one with a cycle.
 */
export function jsonWithBigInts(body: unknown): string | undefined {
  return JSON.stringify(body, (_key, value: unknown) => (typeof value === 'bigint' ? String(value) : value));
}
