/**
 * The options of `@RawBody()`.
 */
export interface RawBodyOptions {
  /**
   * Whether a request without a body is a 400.
   */
  required?: boolean;

  /**
   * The options of the body parser of the action, over those of the server, such as `{ limit: '5mb' }` on Express or
   * `{ jsonLimit: '5mb' }` on Koa. The options of the body decorators of an action are merged in the order of its
   * parameters.
   */
  options?: object;
}
