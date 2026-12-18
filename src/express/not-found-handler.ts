import type { RequestHandler } from 'express';
import express from 'express';
import { checkedErrorFormatter } from '../utils/error-formatter.util.js';
import { ExpressDriver } from './express-driver.js';
import type { NotFoundHandlerOptions } from './interfaces/not-found-handler-options.interface.js';

/**
 * A final handler for the requests that no route of an Express application answers, to register after everything
 * else: a 404 in the format of the errors of a JSON server, the problem details of a NotFoundError as
 * `application/problem+json`, with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`, where Express
 * would send an HTML page. `createExpressServer` does not register one, so that the routes and the handlers that the
 * application registers after it still run: `app.use(notFoundHandler({ errorFormatter }))`.
 */
export function notFoundHandler(options: NotFoundHandlerOptions = {}): RequestHandler {
  const driver = new ExpressDriver(express.Router());
  driver.isDefaultErrorHandlingEnabled = true;
  driver.developmentMode = false;
  const errorFormatter = checkedErrorFormatter(options.errorFormatter);
  if (errorFormatter !== undefined) driver.errorFormatter = errorFormatter;
  return driver.notFoundHandler();
}
