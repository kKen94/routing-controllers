import koaMulter from '@koa/multer';
import Router from '@koa/router';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import Koa from 'koa';
import multer from 'multer';
import type { IncomingMessage, Server } from 'node:http';
import { createExecutor } from '../../src/driver/create-executor';
import type { RoutingControllersOptions } from '../../src/index';
import { createExpressServer, useExpressServer } from '../../src/express';
import type { ExpressServerOptions } from '../../src/express';
import { createKoaServer, KoaDriver, useKoaServer } from '../../src/koa';
import type { KoaServerOptions } from '../../src/koa';

/**
 * A server factory of one driver, for the specs that run on both.
 */
export type ServerFactory = (options: RoutingControllersOptions) => { listen(port: number): Server };

/**
 * A server factory of one driver that also takes the options of the body parsers of that driver.
 */
export type BodyParserFactory = (options: RoutingControllersOptions & { bodyParser?: unknown }) => {
  listen(port: number): Server;
};

/**
 * The two drivers, for `describe.each`.
 */
export const drivers: [['express', BodyParserFactory], ['koa', BodyParserFactory]] = [
  ['express', options => createExpressServer(options as ExpressServerOptions)],
  ['koa', options => createKoaServer(options as KoaServerOptions)],
];

/**
 * The two drivers with the upload module each of them takes, for the specs with uploads.
 */
export const uploadDrivers: [['express', ServerFactory], ['koa', ServerFactory]] = [
  ['express', options => createExpressServer({ ...options, multer })],
  ['koa', options => createKoaServer({ ...options, multer: koaMulter })],
];

/**
 * A server factory of one driver for an application whose first middleware waits for `before`, which receives the
 * request of Node.js: for the specs where something reads the body before the routes.
 */
export type BehindFactory = (
  before: (request: IncomingMessage) => Promise<void>,
  options: RoutingControllersOptions,
) => { listen(port: number): Server };

/**
 * The two drivers behind a middleware of the application, for `describe.each`.
 */
export const driversBehindMiddleware: [['express', BehindFactory], ['koa', BehindFactory]] = [
  [
    'express',
    (before, options) => {
      const app = express();
      app.use((request: Request, _response: Response, next: NextFunction) => {
        before(request).then(() => next(), next);
      });
      return useExpressServer(app, options);
    },
  ],
  [
    'koa',
    (before, options) => {
      const app = new Koa();
      app.use(async (context, next) => {
        await before(context.req);
        await next();
      });
      return useKoaServer(app, options);
    },
  ],
];

/**
 * A server factory of each driver with a strict router, which answers a string route only as it is written, with or
 * without its trailing slash: Express with its 'strict routing' setting, or with a strict router of the application,
 * and Koa with a strict @koa/router. Each comes with the name of its driver.
 */
export const strictServers: [name: string, driver: 'express' | 'koa', create: ServerFactory][] = [
  [
    "express with its 'strict routing' setting",
    'express',
    options => {
      const app = express();
      app.set('strict routing', true);
      return useExpressServer(app, options);
    },
  ],
  [
    'express with a strict router',
    'express',
    options => express().use(useExpressServer(express.Router({ strict: true }), options)),
  ],
  [
    'koa with a strict router',
    'koa',
    options => {
      const driver = new KoaDriver(new Koa(), new Router({ strict: true }));
      createExecutor(driver, options);
      return driver.koa;
    },
  ],
];

/**
 * A server factory of each driver with a case-sensitive router, as `strictServers` has them with a strict one.
 */
export const caseSensitiveServers: [name: string, driver: 'express' | 'koa', create: ServerFactory][] = [
  [
    "express with its 'case sensitive routing' setting",
    'express',
    options => {
      const app = express();
      app.set('case sensitive routing', true);
      return useExpressServer(app, options);
    },
  ],
  [
    'express with a case-sensitive router',
    'express',
    options => express().use(useExpressServer(express.Router({ caseSensitive: true }), options)),
  ],
  [
    'koa with a case-sensitive router',
    'koa',
    options => {
      const driver = new KoaDriver(new Koa(), new Router({ sensitive: true }));
      createExecutor(driver, options);
      return driver.koa;
    },
  ],
];
