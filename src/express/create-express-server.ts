import express from 'express';
import type { Application, Router } from 'express';
import { createExecutor } from '../driver/create-executor.js';
import { ExpressDriver } from './express-driver.js';
import type { ExpressServerOptions } from './interfaces/express-server-options.interface.js';

/**
 * Registers the controllers, middlewares and interceptors of the options in an existing Express application or
 * router, and returns it. Middlewares the application registers before this call run before those of
 * routing-controllers.
 */
export function useExpressServer<T extends Application | Router>(app: T, options: ExpressServerOptions = {}): T {
  createExecutor(new ExpressDriver(app, driverOptions(options)), options);
  return app;
}

/**
 * Creates an Express application with the controllers, middlewares and interceptors of the options. The application
 * does not send the `X-Powered-By: Express` header, which only tells a client what the server runs: the application
 * can turn it back on with `app.enable('x-powered-by')`.
 */
export function createExpressServer(options: ExpressServerOptions = {}): Application {
  const app = express();
  app.disable('x-powered-by');
  createExecutor(ownDriver(app, options), options);
  return app;
}

/**
 * Creates an Express router with the controllers, middlewares and interceptors of the options, for an application to
 * mount: `app.use('/api', createExpressRouter(options))`. The router merges the parameters of the path it is mounted
 * on, such as `/tenants/:tenantId`, into those of its actions. The requests that no action answers, and only those,
 * go on to what the application registers after the router.
 */
export function createExpressRouter(options: ExpressServerOptions = {}): Router {
  const router = express.Router({ mergeParams: true });
  createExecutor(ownDriver(router, options), options);
  return router;
}

/**
 * The driver of an application or router that routing-controllers creates, where nothing of the application comes
 * before its own steps: its default error handler answers every error that reaches it.
 */
function ownDriver(app: Application | Router, options: ExpressServerOptions): ExpressDriver {
  const driver = new ExpressDriver(app, driverOptions(options));
  driver.answersEveryError = true;
  return driver;
}

/**
 * The options of the server that the driver takes: the modules and the options of the body parsers.
 */
function driverOptions(options: ExpressServerOptions): Pick<ExpressServerOptions, 'cors' | 'multer' | 'bodyParser'> {
  return { cors: options.cors, multer: options.multer, bodyParser: options.bodyParser };
}
