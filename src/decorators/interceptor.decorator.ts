import { getMetadataArgsStorage } from '../metadata-builder/metadata-args-storage.js';
import { getDecoratedClass } from '../utils/decorator.util.js';

/**
 * Registers a global interceptor.
 */
export function Interceptor(options?: { priority?: number }): ClassDecorator {
  return (target: unknown, key?: unknown, third?: unknown): void => {
    getMetadataArgsStorage().interceptors.push({
      target: getDecoratedClass('@Interceptor()', target, key, third),
      global: true,
      priority: options?.priority ?? 0,
    });
  };
}
