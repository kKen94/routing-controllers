import type { AnyClass } from '../interfaces/class-constructor.type.js';
import { nameOf } from './class-name.util.js';

/**
 * The error of a middleware or an interceptor without the method that the server calls. A class whose method is a field
 * that holds a function has it only once an instance exists, which the container creates for each request.
 *
 * @param role - What the class is for, such as 'middleware'.
 * @param methods - The methods that would do, as the message names them.
 */
export function missingMethodError(role: string, cls: AnyClass, methods: string): TypeError {
  return new TypeError(
    `The ${role} ${nameOf(cls)} has no ${methods}, so it would never run: write it as a method of the class, and not ` +
      'as a field that holds a function.',
  );
}

/**
 * Whether a function is a class, which cannot be called without `new`.
 */
export function isClass(value: AnyClass | ((...args: never) => unknown)): value is AnyClass {
  return /^class\b/.test(Function.prototype.toString.call(value));
}
