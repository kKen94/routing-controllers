import { getMetadataArgsStorage } from '../metadata-builder/metadata-args-storage.js';
import { getDecoratedClass } from '../utils/decorator.util.js';

/**
 * Marks given class as a middleware.
 * Allows to create global middlewares and control order of middleware execution.
 */
export function Middleware(options: { type: 'after' | 'before'; priority?: number }): ClassDecorator {
  return (target: unknown, key?: unknown, third?: unknown): void => {
    getMetadataArgsStorage().middlewares.push({
      target: getDecoratedClass('@Middleware()', target, key, third),
      type: options.type,
      global: true,
      priority: options.priority ?? 0,
    });
  };
}
