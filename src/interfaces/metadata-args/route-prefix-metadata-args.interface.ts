import type { AnyClass } from '../class-constructor.type.js';

/**
 * What `@RoutePrefix()` records.
 */
export interface RoutePrefixMetadataArgs {
  /**
   * The class that the decorator decorates: a controller, or a class that controllers extend.
   */
  target: AnyClass;

  /**
   * The prefix, as the decorator was given it.
   */
  prefix: string;
}
