/**
 * A class that can be instantiated with `new`, whatever the parameters of its constructor, such as a controller, a
 * middleware or the class of a parameter. The library creates such classes with no arguments; code that passes some
 * says which ones the class takes, as `cls as new (request: Request) => T`.
 */
export type ClassConstructor<T> = new (...args: never[]) => T;

/**
 * A class with a public constructor, abstract classes and built-in constructors such as `Date` included, with the type
 * of its instances.
 */
export type AbstractClass<T = unknown> = abstract new (...args: never[]) => T;

/**
 * A class with a private or protected constructor, such as the `DateTime` of luxon, with the type of its instances.
 * TypeScript does not assign it to any type with `new`, but to a `NewableFunction`, which other functions are not.
 */
export interface ClosedClass<T = unknown> extends NewableFunction {
  /**
   * What the instances of the class inherit from.
   */
  readonly prototype: T;
}

/**
 * Any class, whatever its constructor, with the type of its instances.
 */
export type AnyClass<T = unknown> = AbstractClass<T> | ClosedClass<T>;
