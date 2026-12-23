import type { Action } from '../interfaces/action.interface.js';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { UseInterceptorOptions } from '../interfaces/decorator-options/use-interceptor-options.interface.js';
import type { ClassOrMethodDecorator } from '../interfaces/decorator-signatures.interface.js';
import type { UseInterceptorMetadataArgs } from '../interfaces/metadata-args/use-interceptor-metadata-args.interface.js';
import { getMetadataArgsStorage } from '../metadata-builder/metadata-args-storage.js';
import { checkAttached, checkPriority, getDecoratedClassOrMethod } from '../utils/decorator.util.js';

/**
 * Attaches interceptors to a controller, for each of its actions, or to an action: classes with an `intercept` method,
 * or functions of the action and its result.
 *
 * @param interceptors The interceptors, which run in this order.
 */
export function UseInterceptor(
  ...interceptors: (AnyClass | ((action: Action, result: unknown) => unknown))[]
): ClassOrMethodDecorator;
/**
 * Attaches interceptors to a controller, for each of its actions, or to an action, with a priority among all the
 * interceptors of the action, the global ones included.
 *
 * @param args The interceptors, which run in this order, then their options.
 */
export function UseInterceptor(
  ...args: [
    ...interceptors: (AnyClass | ((action: Action, result: unknown) => unknown))[],
    options: UseInterceptorOptions,
  ]
): ClassOrMethodDecorator;
export function UseInterceptor(
  ...args: (UseInterceptorMetadataArgs['interceptor'] | UseInterceptorOptions)[]
): ClassOrMethodDecorator {
  // An interceptor is always a function: an object is the options.
  const last = args.at(-1);
  const options = typeof last === 'object' ? last : {};
  const interceptors = (last === options ? args.slice(0, -1) : args) as UseInterceptorMetadataArgs['interceptor'][];
  return (target: unknown, key?: unknown, descriptor?: unknown): void => {
    const decorated = getDecoratedClassOrMethod('@UseInterceptor()', target, key, descriptor);
    checkPriority('@UseInterceptor()', options.priority);
    checkAttached('@UseInterceptor()', 'interceptor', interceptors);
    for (const interceptor of interceptors) {
      getMetadataArgsStorage().useInterceptors.push({ ...decorated, interceptor, priority: options.priority });
    }
  };
}
