import type { ErrorFormatter } from '../interfaces/error-formatter.type.js';

/**
 * The errorFormatter of the options, checked: a JavaScript caller, or a cast, would otherwise find a value that is no
 * function only with the first error.
 */
export function checkedErrorFormatter(option: unknown): ErrorFormatter | undefined {
  if (option !== undefined && typeof option !== 'function') {
    throw new TypeError('The errorFormatter option must be a function.');
  }
  return option as ErrorFormatter | undefined;
}
