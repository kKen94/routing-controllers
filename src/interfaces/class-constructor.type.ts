/**
 * A class that can be instantiated with `new`, whatever the parameters of its constructor, such as a controller, a
 * middleware or the class of a parameter. The library creates such classes with no arguments; code that passes some
 * says which ones the class takes, as `cls as new (request: Request) => T`.
 */
export type ClassConstructor<T> = new (...args: never[]) => T;

/**
 * Any class, abstract classes and built-in constructors such as `Date` included.
 */
export type AnyClass = abstract new (...args: never[]) => unknown;
