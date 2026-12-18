import type { ActionType } from '../action-type.type.js';
import type { AnyClass } from '../class-constructor.type.js';
import type { HandlerOptions } from '../decorator-options/handler-options.interface.js';

/**
 * Action metadata used to storage information about registered action.
 */
export interface ActionMetadataArgs {
  /**
   * Route to be registered for the action.
   */
  route?: string | RegExp;

  /**
   * Class on which's method this action is attached.
   */
  target: AnyClass;

  /**
   * Object's method that will be executed on this action.
   */
  method: string;

  /**
   * Action-specific options.
   */
  options?: HandlerOptions;

  /**
   * Action type represents http method used for the registered route. Can be one of the value defined in ActionTypes
   * class.
   */
  type: ActionType;
}
