import type { HandlerOptions } from '../interfaces/decorator-options/handler-options.interface.js';
import type { ActionType } from '../interfaces/action-type.type.js';
import { actionDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Registers an action to be executed when request with specified method comes on a given route.
 * Must be applied on a controller action.
 */
export function Method(method: ActionType, route?: string | RegExp, options?: HandlerOptions): MethodDecorator {
  return actionDecorator('@Method()', method, route, options);
}
