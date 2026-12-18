/**
 * Returns a value that a test relies on, such as an element of a list, which the strict settings type as possibly
 * undefined: the test fails here, with the name of what is missing, rather than on a later line.
 *
 * @param value - The value.
 * @param what - What the value is, for the error.
 * @returns The value.
 */
export function defined<T>(value: T | undefined, what = 'The value'): T {
  if (value === undefined) throw new Error(`${what} is undefined.`);
  return value;
}
