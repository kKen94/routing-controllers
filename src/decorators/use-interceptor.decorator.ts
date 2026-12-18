import type { Action } from '../interfaces/action.interface.js';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { ClassOrMethodDecorator } from '../interfaces/decorator-signatures.interface.js';
import { getMetadataArgsStorage } from '../metadata-builder/metadata-args-storage.js';
import { getDecoratedClassOrMethod } from '../utils/decorator.util.js';

/**
 * Specifies a given interceptor middleware or interceptor function to be used for controller or controller action.
 * Must be set to controller action or controller class.
 */
export function UseInterceptor(
  ...interceptors: (AnyClass | ((action: Action, result: unknown) => unknown))[]
): ClassOrMethodDecorator {
  return (target: unknown, key?: unknown, descriptor?: unknown): void => {
    const decorated = getDecoratedClassOrMethod('@UseInterceptor()', target, key, descriptor);
    for (const interceptor of interceptors) {
      getMetadataArgsStorage().useInterceptors.push({ ...decorated, interceptor });
    }
  };
}
