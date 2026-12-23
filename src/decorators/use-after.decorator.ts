import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { ClassOrMethodDecorator } from '../interfaces/decorator-signatures.interface.js';
import { getMetadataArgsStorage } from '../metadata-builder/metadata-args-storage.js';
import { checkAttached, getDecoratedClassOrMethod } from '../utils/decorator.util.js';

/**
 * Specifies a given middleware to be used for controller or controller action AFTER the action executes.
 * Must be set to controller action or controller class.
 */
export function UseAfter(...middlewares: (AnyClass | ((...args: never) => unknown))[]): ClassOrMethodDecorator {
  return (target: unknown, key?: unknown, descriptor?: unknown): void => {
    const decorated = getDecoratedClassOrMethod('@UseAfter()', target, key, descriptor);
    checkAttached('@UseAfter()', 'middleware', middlewares);
    for (const middleware of middlewares) {
      getMetadataArgsStorage().uses.push({ ...decorated, middleware, afterAction: true });
    }
  };
}
