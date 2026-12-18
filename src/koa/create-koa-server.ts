import type Koa from 'koa';
import { createExecutor } from '../driver/create-executor.js';
import { KoaDriver } from './koa-driver.js';
import type { KoaServerOptions } from './interfaces/koa-server-options.interface.js';

/**
 * Registers the controllers, middlewares and interceptors of the options in an existing Koa application, and returns
 * it. Middlewares the application registers before this call run before those of routing-controllers.
 */
export function useKoaServer<T extends Koa>(app: T, options: KoaServerOptions = {}): T {
  createExecutor(new KoaDriver(app, undefined, driverOptions(options)), options);
  return app;
}

/**
 * Creates a Koa application with the controllers, middlewares and interceptors of the options. The requests that Koa
 * would answer with a 404 or a 405 in text, as one that no route matches, get the format of the other errors of the
 * server, such as problem details on a JSON server.
 */
export function createKoaServer(options: KoaServerOptions = {}): Koa {
  const driver = new KoaDriver(undefined, undefined, driverOptions(options));
  // First, so that it sees the response that every other middleware leaves.
  driver.answerUnmatchedRequests();
  createExecutor(driver, options);
  return driver.koa;
}

/**
 * The options of the server that the driver takes: the modules and the options of the body parser.
 */
function driverOptions(options: KoaServerOptions): Pick<KoaServerOptions, 'cors' | 'multer' | 'bodyParser'> {
  return { cors: options.cors, multer: options.multer, bodyParser: options.bodyParser };
}
