import type { Action } from '../interfaces/action.interface.js';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { UseInterceptorMetadataArgs } from '../interfaces/metadata-args/use-interceptor-metadata-args.interface.js';

/**
 * "Use interceptor" metadata.
 */
export class InterceptorMetadata {
  // -------------------------------------------------------------------------
  // Properties
  // -------------------------------------------------------------------------

  /**
   * Object class of the interceptor class.
   */
  target: AnyClass;

  /**
   * Method used by this "use".
   */
  method?: string;

  /**
   * Interceptor class or function to be executed by this "use".
   */
  interceptor: AnyClass | ((action: Action, result: unknown) => unknown);

  /**
   * Indicates if this interceptor is global or not.
   */
  global?: boolean;

  /**
   * The place of the interceptor among all those of an action, global or not: the highest runs first. 0 by default.
   */
  priority: number;

  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  constructor(args: UseInterceptorMetadataArgs) {
    this.target = args.target;
    this.method = args.method;
    this.interceptor = args.interceptor;
    this.priority = args.priority ?? 0;
    this.global = args.global;
  }
}
