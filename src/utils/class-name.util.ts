import type { AnyClass } from '../interfaces/class-constructor.type.js';

/**
 * The name of a class in a message.
 */
export function nameOf(cls: AnyClass | BigIntConstructor): string {
  return cls.name === '' ? 'an anonymous class' : cls.name;
}

/**
 * The name of an action in a message: that of its controller, then that of its method.
 */
export function nameOfAction({ target, method }: { readonly target: AnyClass; readonly method: string }): string {
  return `${nameOf(target)}.${method}`;
}

/**
 * Gives a handler the name of what it runs, for the stacks of errors, the debuggers and the tracing tools.
 */
export function namedHandler<T extends object>(handler: T, name: string): T {
  return Object.defineProperty(handler, 'name', { value: name });
}
