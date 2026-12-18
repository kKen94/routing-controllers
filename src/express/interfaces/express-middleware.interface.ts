import type { NextFunction, Request, Response } from 'express';

/**
 * Used to register middlewares.
 * This signature is used for express middlewares.
 */
export interface ExpressMiddlewareInterface {
  /**
   * Called before controller action is being executed.
   * This signature is used for Express Middlewares. A failure, thrown or as a rejected promise, goes to the error
   * handling once: routing-controllers passes it to `next`.
   */
  use(request: Request, response: Response, next: NextFunction): unknown;
}
