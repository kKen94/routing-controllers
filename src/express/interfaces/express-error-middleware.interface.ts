import type { NextFunction, Request, Response } from 'express';

/**
 * Express error middlewares can implement this interface. They run before the default error handler of
 * routing-controllers, which answers only when none of them did: one can answer the error itself, or pass it on with
 * `next(error)`. A failure, thrown or as a rejected promise, goes to the next error middleware.
 */
export interface ExpressErrorMiddlewareInterface {
  /**
   * Called with the error of an action, of a middleware or of a previous error middleware.
   */
  error(error: unknown, request: Request, response: Response, next: NextFunction): void | Promise<void>;
}
