import type { Action } from '../action.interface.js';
import type { AnyClass } from '../class-constructor.type.js';

/**
 * Metadata used to store registered intercept for a specific controller or controller action.
 */
export interface UseInterceptorMetadataArgs {
  /**
   * Controller class where this intercept was used.
   */
  target: AnyClass;

  /**
   * Controller method to which this intercept is applied.
   * If method is not given it means intercept is used on the controller.
   * Then intercept is applied to all controller's actions.
   */
  method?: string;

  /**
   * Interceptor class or a function to be executed.
   */
  interceptor: AnyClass | ((action: Action, result: unknown) => unknown);

  /**
   * Indicates if this interceptor is global, thous applied to all routes.
   */
  global?: boolean;

  /**
   * The priority that the options of `@UseInterceptor()` give, if any. Without one, that of the `@Interceptor()` of the
   * class counts, else 0.
   */
  priority?: number;
}
