import type { NextFunction, Request, Response } from 'express';
import session from 'express-session';
import type { Context, Middleware, Next } from 'koa';
import { createSession } from 'koa-session';

/**
 * A session middleware for both drivers: express-session on Express, koa-session on Koa.
 */
export class SessionMiddleware {
  private readonly expressSession = session({
    secret: '19majkel94_helps_pleerock',
    resave: false,
    saveUninitialized: true,
  });

  private koaSession?: Middleware;

  public use(requestOrContext: Request | Context, responseOrNext: Response | Next, next?: NextFunction): unknown {
    if (next !== undefined) {
      this.expressSession(requestOrContext as Request, responseOrNext as Response, next);
      return undefined;
    }
    const context = requestOrContext as Context;
    // Unsigned cookies, so that the tests need no keys.
    this.koaSession ??= createSession({ signed: false }, context.app);
    return this.koaSession(context, responseOrNext as Next);
  }
}
