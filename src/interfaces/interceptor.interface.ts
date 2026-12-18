import type { Action } from './action.interface.js';

/**
 * Classes that intercepts response result must implement this interface.
 */
export interface InterceptorInterface {
  /**
   * Called before success response is being sent to the request.
   * Returned result, or the value of a returned promise, will be sent to the user.
   */
  intercept(action: Action, result: unknown): unknown;
}
