import type { HandlerOptions } from '../interfaces/decorator-options/handler-options.interface.js';
import { actionDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Registers an action to be executed when PUT request comes on a given route.
 * Must be applied on a controller action.
 */
export function Put(route?: string | RegExp, options?: HandlerOptions): MethodDecorator {
  return actionDecorator('@Put()', 'put', route, options);
}
