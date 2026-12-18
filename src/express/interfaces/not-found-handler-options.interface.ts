import type { ErrorFormatter } from '../../interfaces/error-formatter.type.js';

/**
 * The options of `notFoundHandler()`.
 */
export interface NotFoundHandlerOptions {
  /**
   * Shapes the 404 response, as the `errorFormatter` option of the server shapes the other error responses: give it
   * the same function, so that every error of the server has one shape.
   */
  errorFormatter?: ErrorFormatter;
}
