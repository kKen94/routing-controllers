import type { AnyClass } from '../interfaces/class-constructor.type.js';

/**
 * The public classes whose instances the other copies of the library recognize, with the key that marks their
 * prototypes.
 */
const MARKS = new WeakMap<AnyClass, symbol>();

/**
 * Marks the prototype of a public class with a key that is the same in every copy of the library loaded in one process,
 * such as its ESM and its CommonJS build, or a copy of 1.x that a dependency brings, whose classes are otherwise
 * distinct. The instances of the class and of its subclasses carry the mark, through their prototype chain.
 */
export function nameSharedClass(cls: AnyClass, name: string): void {
  const mark = Symbol.for(`@kken94/routing-controllers.${name}.v1`);
  Object.defineProperty(cls.prototype, mark, { value: true });
  MARKS.set(cls, mark);
}

/**
 * The instanceof of the classes marked with nameSharedClass: true for the instances of the class and of its
 * subclasses, from any copy of the library. A class without a mark, such as a subclass that the application declares,
 * gets the plain check.
 */
export function isSharedInstance(cls: AnyClass, value: unknown): boolean {
  if (Function.prototype[Symbol.hasInstance].call(cls, value)) return true;
  const mark = MARKS.get(cls);
  return (
    mark !== undefined &&
    typeof value === 'object' &&
    value !== null &&
    (value as Record<symbol, unknown>)[mark] === true
  );
}
