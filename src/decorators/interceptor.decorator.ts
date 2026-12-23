import { getMetadataArgsStorage } from '../metadata-builder/metadata-args-storage.js';
import { checkPriority, getDecoratedClass } from '../utils/decorator.util.js';

/**
 * Defines a class as an interceptor, which the `interceptors` option of the server registers as a global one. Its
 * `priority`, 0 by default, is its place among all the interceptors of an action, the highest first: it counts for a
 * global interceptor, and for one that `@UseInterceptor()` attaches without a priority of its own.
 */
export function Interceptor(options?: { priority?: number }): ClassDecorator {
  return (target: unknown, key?: unknown, third?: unknown): void => {
    const decorated = getDecoratedClass('@Interceptor()', target, key, third);
    checkPriority('@Interceptor()', options?.priority);
    getMetadataArgsStorage().interceptors.push({
      target: decorated,
      global: true,
      priority: options?.priority ?? 0,
    });
  };
}
