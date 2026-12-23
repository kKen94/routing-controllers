import type { AnyClass } from '../class-constructor.type.js';

/**
 * Metadata used to store registered interceptor.
 */
export interface InterceptorMetadataArgs {
  /**
   * Object class of the interceptor class.
   */
  target: AnyClass;

  /**
   * Indicates if this interceptor is global, thous applied to all routes.
   */
  global: boolean;

  /**
   * The place of the interceptor among all those of an action: the highest runs first.
   */
  priority: number;
}
