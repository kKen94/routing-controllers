import type { ControllerOptions } from '../interfaces/decorator-options/controller-options.interface.js';
import { getMetadataArgsStorage } from '../metadata-builder/metadata-args-storage.js';
import { getDecoratedClass } from '../utils/decorator.util.js';

/**
 * Defines a class as a controller.
 * Each decorated controller method is served as a controller action.
 * Controller actions are executed when request come.
 *
 * @param baseRoute Extra path you can apply as a base route to all controller actions
 * @param options Extra options that apply to all controller actions
 */
export function Controller(baseRoute?: string, options?: ControllerOptions): ClassDecorator {
  return (target: unknown, key?: unknown, third?: unknown): void => {
    getMetadataArgsStorage().controllers.push({
      type: 'default',
      target: getDecoratedClass('@Controller()', target, key, third),
      route: baseRoute,
      options,
    });
  };
}
