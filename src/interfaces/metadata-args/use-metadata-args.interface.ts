import type { AnyClass } from '../class-constructor.type.js';

/**
 * Metadata used to store registered middlewares.
 */
export interface UseMetadataArgs {
  /**
   * Object class of this "use".
   */
  target: AnyClass;

  /**
   * Method to which this "use" is applied.
   * If method is not given it means "use" is used on the controller. Then "use" applied to all controller's actions.
   */
  method?: string;

  /**
   * Middleware to be executed for this "use".
   */
  middleware: AnyClass | ((...args: never) => unknown);

  /**
   * Indicates if middleware must be executed after routing action is executed.
   */
  afterAction: boolean;
}
