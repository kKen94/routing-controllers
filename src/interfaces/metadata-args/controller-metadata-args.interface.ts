import type { ControllerOptions } from '../decorator-options/controller-options.interface.js';
import type { AnyClass } from '../class-constructor.type.js';

/**
 * Controller metadata used to storage information about registered controller.
 */
export interface ControllerMetadataArgs {
  /**
   * Indicates object which is used by this controller.
   */
  target: AnyClass;

  /**
   * Base route for all actions registered in this controller.
   */
  route?: string;

  /**
   * Controller type. Can be default or json-typed. Json-typed controllers operate with json requests and responses.
   */
  type: 'default' | 'json';

  /**
   * Options that apply to all controller actions.
   */
  options?: ControllerOptions;
}
