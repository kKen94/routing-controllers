import { kindOf } from './kind-of.util.js';
import type { AnyClass } from '../interfaces/class-constructor.type.js';

/**
 * Tells the context of a standard decorator from the arguments of an `experimentalDecorators` decorator.
 */
function isDecoratorContext(value: unknown): value is DecoratorContext {
  return typeof value === 'object' && value !== null && 'kind' in value;
}

function rejectStandardDecorator(decorator: string): never {
  throw new TypeError(
    `${decorator} was applied as a standard decorator. @kken94/routing-controllers works with the decorators of ` +
      '"experimentalDecorators": true and "emitDecoratorMetadata": true in tsconfig.json; with swc, ' +
      'jsc.transform.legacyDecorator and jsc.transform.decoratorMetadata; with Babel, ' +
      '@babel/plugin-proposal-decorators with version "legacy" and babel-plugin-transform-typescript-metadata.',
  );
}

/**
 * Names what a misplaced decorator was applied to, from the arguments that `experimentalDecorators` pass: the class
 * for a class or a static member, the prototype for an instance member, with the member name, and the parameter index
 * as the third argument for a parameter.
 */
function describeTarget(target: unknown, key: unknown, third: unknown): string {
  const owner =
    typeof target === 'function' ? target : (target as { constructor?: unknown } | null | undefined)?.constructor;
  const className = typeof owner === 'function' && owner.name !== '' ? owner.name : 'an anonymous class';
  if (key === undefined) {
    return typeof third === 'number' ? `parameter ${String(third)} of the constructor of ${className}` : className;
  }
  const member = `${className}.${typeof key === 'symbol' ? key.toString() : (key as string)}`;
  const kind = typeof target === 'function' ? 'static ' : '';
  if (typeof third === 'number') return `parameter ${String(third)} of the ${kind}method ${member}`;
  if (typeof (third as PropertyDescriptor | undefined)?.value === 'function') return `the ${kind}method ${member}`;
  return third === undefined ? `the ${kind}property ${member}` : `the ${kind}accessor ${member}`;
}

/**
 * The class that a class decorator applies to.
 */
export function getDecoratedClass(decorator: string, target: unknown, key: unknown, third: unknown): AnyClass {
  if (isDecoratorContext(key)) rejectStandardDecorator(decorator);
  if (key !== undefined || third !== undefined || typeof target !== 'function') {
    throw new TypeError(`${decorator} decorates classes, not ${describeTarget(target, key, third)}.`);
  }
  return target;
}

/**
 * The class and the action that a method decorator applies to. Actions are the public instance methods of a
 * controller with a string name: a static method would never be called, and the routes name their methods.
 */
export function getDecoratedMethod(
  decorator: string,
  target: unknown,
  key: unknown,
  descriptor: unknown,
): { target: AnyClass; method: string } {
  if (isDecoratorContext(key)) rejectStandardDecorator(decorator);
  const description = describeTarget(target, key, descriptor);
  if (typeof (descriptor as PropertyDescriptor | undefined)?.value !== 'function') {
    throw new TypeError(`${decorator} decorates the methods of controllers, not ${description}.`);
  }
  if (typeof target === 'function') {
    throw new TypeError(`${decorator} cannot decorate ${description}: actions are instance methods.`);
  }
  if (typeof key !== 'string') {
    throw new TypeError(`${decorator} cannot decorate ${description}: actions need a string name.`);
  }
  return { target: (target as object).constructor, method: key };
}

/**
 * The class, and the action if any, that a decorator for classes and methods applies to.
 */
export function getDecoratedClassOrMethod(
  decorator: string,
  target: unknown,
  key: unknown,
  descriptor: unknown,
): { target: AnyClass; method: string | undefined } {
  if (isDecoratorContext(key)) rejectStandardDecorator(decorator);
  if (key === undefined && descriptor === undefined && typeof target === 'function') {
    return { target, method: undefined };
  }
  if (typeof (descriptor as PropertyDescriptor | undefined)?.value !== 'function') {
    throw new TypeError(
      `${decorator} decorates controllers and their methods, not ${describeTarget(target, key, descriptor)}.`,
    );
  }
  return getDecoratedMethod(decorator, target, key, descriptor);
}

/**
 * Checks the priority that a decorator gives to its interceptors: one that is no finite number, such as NaN, would
 * leave all the interceptors of an action in no certain order.
 */
export function checkPriority(decorator: string, priority: number | undefined): void {
  if (priority === undefined || Number.isFinite(priority)) return;
  throw new TypeError(`${decorator} needs a finite number as its priority, not ${String(priority)}.`);
}

/**
 * Checks the middlewares or the interceptors that a decorator attaches: any other value, such as options, or the
 * undefined that an import cycle gives in place of a class, would fail every request.
 *
 * @param role - What the decorator takes, such as 'middleware'.
 */
export function checkAttached(decorator: string, role: string, values: readonly unknown[]): void {
  // The value may be undefined, so that its place in the list tells whether there is one.
  const other = values.findIndex(value => typeof value !== 'function');
  if (other === -1) return;
  throw new TypeError(`${decorator} takes ${role} classes and functions, not ${kindOf(values[other])}.`);
}

/**
 * The parameter that a parameter decorator applies to: a parameter of a public instance method with a string name.
 */
export function getDecoratedParam(
  decorator: string,
  target: unknown,
  key: unknown,
  index: unknown,
): { object: object; method: string; index: number } {
  const description = describeTarget(target, key, index);
  if (typeof index !== 'number') {
    throw new TypeError(`${decorator} decorates the parameters of actions, not ${description}.`);
  }
  if (key === undefined) {
    throw new TypeError(`${decorator} cannot decorate ${description}: it gives values to the parameters of actions.`);
  }
  if (typeof target === 'function') {
    throw new TypeError(`${decorator} cannot decorate ${description}: actions are instance methods.`);
  }
  if (typeof key !== 'string') {
    throw new TypeError(`${decorator} cannot decorate ${description}: actions need a string name.`);
  }
  return { object: target as object, method: key, index };
}
