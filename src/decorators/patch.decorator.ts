import type { HandlerOptions } from '../interfaces/decorator-options/handler-options.interface.js';
import { actionDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Registers an action to be executed when PATCH request comes on a given route.
 * Must be applied on a controller action.
 */
export function Patch(route?: string | RegExp, options?: HandlerOptions): MethodDecorator {
  return actionDecorator('@Patch()', 'patch', route, options);
}
