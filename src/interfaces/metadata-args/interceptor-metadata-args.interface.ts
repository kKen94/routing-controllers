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
   * The place of the interceptor among all those of an action: the highest runs first.
   */
  priority: number;
}
