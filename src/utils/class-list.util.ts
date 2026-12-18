import type { AnyClass } from '../interfaces/class-constructor.type.js';

/**
 * Reads a list of classes from the options, each class once, in the order given. Anything else, such as the glob
 * strings of earlier versions, stops the server with the fix. The server and the OpenAPI generation read the lists
 * of the same options through it, so that a document describes the controllers the server registers.
 */
export function classList(list: readonly AnyClass[] | undefined, option: string): AnyClass[] {
  if (list === undefined) return [];
  if (!Array.isArray(list)) {
    throw new TypeError(`The ${option} option must be an array of classes.`);
  }
  for (const item of list as readonly unknown[]) {
    if (typeof item !== 'function') {
      throw new TypeError(
        `The ${option} option lists ${typeof item === 'string' ? `'${item}'` : typeof item}, which is not a class: ` +
          'list the classes themselves, imported from their modules. Directories and glob patterns are not loaded.',
      );
    }
  }
  return [...new Set<AnyClass>(list)];
}
