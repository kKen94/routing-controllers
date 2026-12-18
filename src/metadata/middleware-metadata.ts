import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { MiddlewareMetadataArgs } from '../interfaces/metadata-args/middleware-metadata-args.interface.js';

/**
 * Middleware metadata. The drivers ask the container for the instance on each request, with the request's action, so
 * that a per-request container can give each request its own middleware.
 */
export class MiddlewareMetadata {
  // -------------------------------------------------------------------------
  // Properties
  // -------------------------------------------------------------------------

  /**
   * Indicates if this middleware is global, thous applied to all routes.
   */
  global: boolean;

  /**
   * Object class of the middleware class.
   */
  target: AnyClass;

  /**
   * Execution priority of the middleware.
   */
  priority: number;

  /**
   * Indicates if middleware must be executed after routing action is executed.
   */
  type: 'before' | 'after';

  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  constructor(args: MiddlewareMetadataArgs) {
    this.global = args.global;
    this.target = args.target;
    this.priority = args.priority;
    this.type = args.type;
  }
}
