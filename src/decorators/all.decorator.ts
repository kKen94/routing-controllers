import type { HandlerOptions } from '../interfaces/decorator-options/handler-options.interface.js';
import { actionDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Registers an action to be executed when a request comes on a given route.
 * Must be applied on a controller action.
 */
export function All(route?: string | RegExp, options?: HandlerOptions): MethodDecorator {
  return actionDecorator('@All()', 'all', route, options);
}
