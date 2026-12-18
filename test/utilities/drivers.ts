import koaMulter from '@koa/multer';
import multer from 'multer';
import type { Server } from 'node:http';
import type { RoutingControllersOptions } from '../../src/index';
import { createExpressServer } from '../../src/express';
import { createKoaServer } from '../../src/koa';

/**
 * A server factory of one driver, for the specs that run on both.
 */
export type ServerFactory = (options: RoutingControllersOptions) => { listen(port: number): Server };

/**
 * The two drivers, for `describe.each`.
 */
export const drivers: [['express', ServerFactory], ['koa', ServerFactory]] = [
  ['express', options => createExpressServer(options)],
  ['koa', options => createKoaServer(options)],
];

/**
 * The two drivers with the upload module each of them takes, for the specs with uploads.
 */
export const uploadDrivers: [['express', ServerFactory], ['koa', ServerFactory]] = [
  ['express', options => createExpressServer({ ...options, multer })],
  ['koa', options => createKoaServer({ ...options, multer: koaMulter })],
];
