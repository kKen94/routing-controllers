// The types of the server factories, with the strict settings of the library: the options take lists of classes and
// the modules the drivers use, and the factories return the application of their framework.
import express from 'express';
import type { Application, Express, RequestHandler } from 'express';
import Koa from 'koa';
import type { Middleware as KoaMiddleware } from 'koa';
import { Controller, Get, Interceptor, Middleware } from '../../src/index.js';
import type { Action, InterceptorInterface } from '../../src/index.js';
import { createExpressServer, useExpressServer } from '../../src/express/index.js';
import type { ExpressMulter } from '../../src/express/index.js';
import { createKoaServer, useKoaServer } from '../../src/koa/index.js';
import type { KoaMulter } from '../../src/koa/index.js';

@Controller('/listed')
class ListedController {
  @Get('/')
  list(): string[] {
    return [];
  }
}

@Middleware({ type: 'before' })
class ListedMiddleware {
  use(_request: unknown, _response: unknown, next: () => void): void {
    next();
  }
}

@Interceptor()
class ListedInterceptor implements InterceptorInterface {
  intercept(_action: Action, result: unknown): unknown {
    return result;
  }
}

abstract class AbstractController {}

declare const cors: RequestHandler;
declare const koaCors: KoaMiddleware;
declare const multer: ExpressMulter;
declare const koaMulter: KoaMulter;

export const expressApp: Application = createExpressServer({
  controllers: [ListedController, AbstractController],
  middlewares: [ListedMiddleware],
  interceptors: [ListedInterceptor],
  cors,
  multer,
});
export const koaApp: Koa = createKoaServer({ controllers: [ListedController], cors: koaCors, multer: koaMulter });

// useExpressServer and useKoaServer give back the application they were given, with its own type.
const ownExpress: Express & { owner: string } = Object.assign(express(), { owner: 'the application' });
export const usedExpress: typeof ownExpress = useExpressServer(ownExpress, { controllers: [ListedController] });
class OwnKoa extends Koa {
  owner = 'the application';
}
export const usedKoa: OwnKoa = useKoaServer(new OwnKoa(), { controllers: [ListedController] });

// @ts-expect-error: glob strings are no longer loaded; the lists take classes
createExpressServer({ controllers: ['src/controllers/*.ts'] });

// @ts-expect-error: a function that is not a class
createKoaServer({ middlewares: [() => undefined] });

// @ts-expect-error: cors takes a middleware, such as cors() from the cors package
createExpressServer({ cors: true });

// @ts-expect-error: cors takes a middleware, such as cors() from @koa/cors
createKoaServer({ cors: { origin: '*' } });

// @ts-expect-error: the Express driver takes multer, not @koa/multer
createExpressServer({ multer: koaMulter });

// @ts-expect-error: the options of the Express driver are not those of the Koa driver
createKoaServer({ cors });

// @ts-expect-error: errorOverridingMap is removed; an error middleware of the application can change an error
createExpressServer({ errorOverridingMap: { BadRequestError: { message: 'Wrong input' } } });

// The options of the body parsers: one object per parser on Express, the options of @koa/bodyparser on Koa.
createExpressServer({ bodyParser: { json: { limit: '1mb' }, text: { limit: '1mb' } } });
createKoaServer({ bodyParser: { jsonLimit: '2mb', formLimit: '100kb' } });

// @ts-expect-error: the Express driver takes the options of each of its parsers apart
createExpressServer({ bodyParser: { limit: '1mb' } });

// @ts-expect-error: the options of @koa/bodyparser are not those of the parsers of Express
createKoaServer({ bodyParser: { json: { limit: '1mb' } } });
