/**
 * What a value is, for the messages that refuse it, which never quote it: 'an array', 'null', 'a string', 'an object'.
 */
export function kindOf(value: unknown): string {
  if (Array.isArray(value)) return 'an array';
  if (value === null || value === undefined) return String(value);
  return typeof value === 'object' ? 'an object' : `a ${typeof value}`;
}
