import type { HandlerOptions } from '../interfaces/decorator-options/handler-options.interface.js';
import { actionDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Registers an action to be executed when HEAD request comes on a given route.
 * Must be applied on a controller action.
 */
export function Head(route?: string | RegExp, options?: HandlerOptions): MethodDecorator {
  return actionDecorator('@Head()', 'head', route, options);
}
