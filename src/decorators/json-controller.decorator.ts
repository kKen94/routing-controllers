import type { ControllerOptions } from '../interfaces/decorator-options/controller-options.interface.js';
import { getMetadataArgsStorage } from '../metadata-builder/metadata-args-storage.js';
import { getDecoratedClass } from '../utils/decorator.util.js';

/**
 * Defines a class as a JSON controller. If JSON controller is used, then all controller actions will return
 * a serialized json data, and its response content-type always will be application/json.
 *
 * @param baseRoute Extra path you can apply as a base route to all controller actions
 * @param options Extra options that apply to all controller actions
 */
export function JsonController(baseRoute?: string, options?: ControllerOptions): ClassDecorator {
  return (target: unknown, key?: unknown, third?: unknown): void => {
    getMetadataArgsStorage().controllers.push({
      type: 'json',
      target: getDecoratedClass('@JsonController()', target, key, third),
      route: baseRoute,
      options,
    });
  };
}
