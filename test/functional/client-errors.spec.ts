import express from 'express';
import type { Application, NextFunction, Request, Response } from 'express';
import type { Context, Next } from 'koa';
import { Authorized } from '../../src/decorators/authorized.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { createParamDecorator } from '../../src/decorators/create-param-decorator.decorator';
import { CurrentUser } from '../../src/decorators/current-user.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { Res } from '../../src/decorators/res.decorator';
import { UseAfter } from '../../src/decorators/use-after.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import { createExecutor } from '../../src/driver/create-executor';
import type { Action, RoutingControllersOptions } from '../../src/index';
import { createExpressServer, ExpressDriver, useExpressServer } from '../../src/express';
import type { ExpressMiddlewareInterface } from '../../src/express';
import { createKoaServer } from '../../src/koa';
import { drivers } from '../utilities/drivers';
import type { ServerFactory } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { PROBLEM_JSON, problem, SERVER_ERROR } from '../utilities/problems';

// The errors that carry their own 4xx status: the status describes the request when the error says that its message
// is for the client (expose, as http-errors sets it), or when it was raised while the request was checked, before the
// action ran, as the 401 of express-jwt or passport. Any other error keeps the generic 500, such as the error of a
// request that an action sent to another server.

/**
 * An error as express-jwt, passport or express-oauth2-jwt-bearer make them: a 4xx status, and a message that may quote
 * the request, without expose.
 */
function clientError(name: string, status: number, message: string, field: 'status' | 'statusCode' = 'status'): Error {
  return Object.assign(new Error(message), { name, [field]: status });
}

/**
 * An error whose message is for the client, as http-errors and Koa's context.throw() make them.
 */
function exposedError(name: string, status: number, message: string): Error {
  return Object.assign(new Error(message), { name, status, expose: true });
}

function expiredToken(): never {
  throw clientError('UnauthorizedError', 401, 'jwt expired at 2026-12-16T09:00:00Z');
}

function cacheDown(): never {
  throw clientError('CacheError', 503, 'The cache at 10.0.0.7 is down.');
}

/**
 * A thrown object that is no Error: it has no name, and its status, as the 499 of nginx, no reason phrase.
 */
function namelessStatus(): never {
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- some libraries throw such objects.
  throw { status: 499 };
}

const Tenant = createParamDecorator({
  value: (action: Action) => {
    if ((action.request as { headers: Record<string, unknown> }).headers['x-tenant'] === undefined) {
      throw clientError('TenantError', 422, 'No x-tenant header in the request.');
    }
    return 'acme';
  },
});

@JsonController('/client-errors')
class ClientErrorController {
  @Get('/middleware')
  @UseBefore(expiredToken)
  middleware(): string {
    return 'never';
  }

  @Get('/nameless')
  @UseBefore(namelessStatus)
  nameless(): string {
    return 'never';
  }

  @Get('/server-status')
  @UseBefore(cacheDown)
  serverStatus(): string {
    return 'never';
  }

  @Get('/authorized')
  @Authorized()
  authorized(): string {
    return 'never';
  }

  @Get('/current-user')
  currentUser(@CurrentUser() user: unknown): unknown {
    return user;
  }

  @Get('/tenant')
  tenant(@Tenant tenant: string): unknown {
    return { tenant };
  }

  @Get('/exposed')
  exposed(): never {
    throw exposedError('ConflictError', 409, 'The name is taken.');
  }

  @Get('/exposed-without-name')
  exposedWithoutName(): never {
    throw exposedError('', 409, 'The name is taken.');
  }

  @Get('/exposed-server-status')
  exposedServerStatus(): never {
    throw exposedError('BadGatewayError', 502, 'The bank at 10.0.0.9 refused the call.');
  }

  // A status that is no error's, as that of a redirect which the action followed.
  @Get('/exposed-found')
  exposedFound(): never {
    throw exposedError('RedirectError', 302, 'Moved to http://10.0.0.9/.');
  }

  // The error of a request that the action sent to another server, as axios makes them: its status describes that
  // server's answer, not this request.
  @Get('/upstream')
  upstream(): never {
    throw clientError('AxiosError', 404, 'Request failed with status code 404');
  }
}

@Controller('/client-errors-text')
class TextClientErrorController {
  @Get('/middleware')
  @UseBefore(expiredToken)
  middleware(): string {
    return 'never';
  }
}

const options: RoutingControllersOptions = {
  controllers: [ClientErrorController, TextClientErrorController],
  authorizationChecker: () => {
    throw clientError('UnauthorizedError', 401, 'invalid signature for the token of user 42');
  },
  currentUserChecker: () => {
    throw clientError('InsufficientScopeError', 403, 'Missing scope read:users', 'statusCode');
  },
};

describe.each(drivers)('client errors on %s', (_driver, create: ServerFactory) => {
  const server = serve(() => create(options));

  /**
   * The status and the body of an error response, whose headers say that it is not to be kept or sniffed.
   */
  async function answer(path: string): Promise<[number, unknown]> {
    const response = await fetch(`${server.url}${path}`);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    const type = response.headers.get('content-type') ?? '';
    return [response.status, type === PROBLEM_JSON ? await response.json() : await response.text()];
  }

  it('answers the 4xx status of an error of a middleware before the action, with the reason of the status', async () => {
    expect(await answer('/client-errors/middleware')).toEqual([401, problem(401, 'UnauthorizedError')]);
    expect(await answer('/client-errors-text/middleware')).toEqual([401, 'Unauthorized']);
  });

  it('answers the 4xx status of an error of the authorizationChecker', async () => {
    expect(await answer('/client-errors/authorized')).toEqual([401, problem(401, 'UnauthorizedError')]);
  });

  it('answers the 4xx statusCode of an error of the currentUserChecker', async () => {
    expect(await answer('/client-errors/current-user')).toEqual([403, problem(403, 'InsufficientScopeError')]);
  });

  it('answers the 4xx status of an error of a parameter decorator', async () => {
    expect(await answer('/client-errors/tenant')).toEqual([422, problem(422, 'TenantError')]);
    const response = await fetch(`${server.url}/client-errors/tenant`, { headers: { 'x-tenant': 'acme' } });
    expect(await response.json()).toEqual({ tenant: 'acme' });
  });

  it('answers the 4xx status and the message of an exposed error, also from the action', async () => {
    expect(await answer('/client-errors/exposed')).toEqual([409, problem(409, 'ConflictError', 'The name is taken.')]);
    expect(await answer('/client-errors/exposed-without-name')).toEqual([
      409,
      problem(409, 'Error', 'The name is taken.'),
    ]);
  });

  it('answers a thrown object without a name, whose status has no reason phrase, in generic words', async () => {
    expect(await answer('/client-errors/nameless')).toEqual([499, problem(499, 'Error')]);
  });

  it('keeps the generic 500 for a 4xx status of the action that is not exposed', async () => {
    expect(await answer('/client-errors/upstream')).toEqual([500, SERVER_ERROR]);
  });

  it('keeps the generic 500 for a status that is not a 4xx, exposed or not', async () => {
    expect(await answer('/client-errors/server-status')).toEqual([500, SERVER_ERROR]);
    expect(await answer('/client-errors/exposed-server-status')).toEqual([500, SERVER_ERROR]);
    expect(await answer('/client-errors/exposed-found')).toEqual([500, SERVER_ERROR]);
  });
});

describe.each(drivers)('a client error of a global middleware before the actions on %s', (_driver, create) => {
  @Middleware({ type: 'before' })
  class FailingBeforeMiddleware {
    use(): never {
      expiredToken();
    }
  }

  const server = serve(() => create({ middlewares: [FailingBeforeMiddleware] }));

  it('is answered with its status', async () => {
    const response = await fetch(`${server.url}/no-action-here`);
    expect([response.status, await response.json()]).toEqual([401, problem(401, 'UnauthorizedError')]);
  });
});

describe.each(drivers)('a client error of a global middleware after the actions on %s', (_driver, create) => {
  // It runs once the request has been checked, or found no action: its errors are faults of the server.
  @Middleware({ type: 'after' })
  class FailingAfterMiddleware {
    use(): never {
      throw clientError('UnauthorizedError', 401, 'The session of user 42 expired.');
    }
  }

  const server = serve(() => create({ middlewares: [FailingAfterMiddleware] }));

  it('keeps the generic 500', async () => {
    const response = await fetch(`${server.url}/no-action-here`);
    expect([response.status, await response.json()]).toEqual([500, SERVER_ERROR]);
  });
});

describe.each(drivers)('client errors in development mode on %s', (_driver, create: ServerFactory) => {
  const server = serve(() => create({ ...options, development: true }));

  it('adds the message and the stack, as for any error', async () => {
    const response = await fetch(`${server.url}/client-errors/middleware`);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      ...problem(401, 'UnauthorizedError', 'jwt expired at 2026-12-16T09:00:00Z'),
      stack: expect.stringContaining('expiredToken') as unknown,
    });
  });
});

// A plain-function middleware that passes its error to next, as express-jwt and passport do.
describe('a client error that an Express middleware function passes to next', () => {
  function expiredJwt(_request: Request, _response: Response, next: NextFunction): void {
    next(clientError('UnauthorizedError', 401, 'jwt expired'));
  }

  function failingStore(_request: Request, _response: Response, next: NextFunction): void {
    next(clientError('StoreError', 503, 'The session store is down.'));
  }

  @JsonController('/passed')
  class PassedController {
    @Get('/client')
    @UseBefore(expiredJwt)
    client(): string {
      return 'never';
    }

    @Get('/server')
    @UseBefore(failingStore)
    server(): string {
      return 'never';
    }

    // A middleware after the action checks no request, even when the action left the answer to it.
    @Get('/after')
    @UseAfter(expiredJwt)
    after(@Res() response: Response): Response {
      return response;
    }
  }

  const server = serve(() => createExpressServer({ controllers: [PassedController] }));

  it('is answered with its status, in the format of the action', async () => {
    const response = await fetch(`${server.url}/passed/client`);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(problem(401, 'UnauthorizedError'));
  });

  it('leaves another error to the generic 500', async () => {
    const response = await fetch(`${server.url}/passed/server`);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(SERVER_ERROR);
  });

  it('leaves the error of a middleware after the action to the generic 500', async () => {
    const response = await fetch(`${server.url}/passed/after`);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(SERVER_ERROR);
  });
});

// A middleware class that passes its error to next, as a class that wraps express-jwt or passport does: its 4xx is
// kept, as for a middleware function.
describe('a client error that an Express middleware class passes to next', () => {
  class ExpiredJwt implements ExpressMiddlewareInterface {
    use(_request: Request, _response: Response, next: NextFunction): void {
      next(clientError('UnauthorizedError', 401, 'jwt expired'));
    }
  }

  class FailingStore implements ExpressMiddlewareInterface {
    use(_request: Request, _response: Response, next: NextFunction): void {
      next(new Error('The session store at 10.0.0.8 is down.'));
    }
  }

  @JsonController('/passed-by-class')
  class PassedByClassController {
    @Get('/client')
    @UseBefore(ExpiredJwt)
    client(): string {
      return 'never';
    }

    @Get('/server')
    @UseBefore(FailingStore)
    server(): string {
      return 'never';
    }

    @Get('/after')
    @UseAfter(ExpiredJwt)
    after(@Res() response: Response): Response {
      return response;
    }
  }

  const server = serve(() => createExpressServer({ controllers: [PassedByClassController] }));

  it('is answered with its status, in the format of the action', async () => {
    const response = await fetch(`${server.url}/passed-by-class/client`);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(problem(401, 'UnauthorizedError'));
  });

  it('leaves another error to the generic 500', async () => {
    const response = await fetch(`${server.url}/passed-by-class/server`);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(SERVER_ERROR);
  });

  it('leaves the error of a middleware after the action to the generic 500', async () => {
    const response = await fetch(`${server.url}/passed-by-class/after`);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(SERVER_ERROR);
  });
});

// Koa answered the errors of a middleware function itself, as text; they now take the format of the action, as those
// of a middleware class and as on Express.
describe('an error of a Koa middleware function', () => {
  let failures = 0;

  async function expiredJwt(context: Context): Promise<void> {
    await Promise.resolve();
    context.throw(401, 'The token expired.');
  }

  async function counting(_context: Context, next: Next): Promise<void> {
    try {
      await next();
    } catch (error) {
      failures += 1;
      throw error;
    }
  }

  @JsonController('/koa-functions')
  class KoaFunctionController {
    @Get('/before')
    @UseBefore(expiredJwt)
    before(): string {
      return 'never';
    }

    @Get('/downstream')
    @UseBefore(counting)
    downstream(): never {
      throw new Error('The action failed.');
    }
  }

  describe('with the default error handler', () => {
    const server = serve(() => createKoaServer({ controllers: [KoaFunctionController] }));

    it('is answered in the format of the action', async () => {
      const response = await fetch(`${server.url}/koa-functions/before`);
      expect(response.status).toBe(401);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(await response.json()).toEqual(problem(401, 'UnauthorizedError', 'The token expired.'));
    });

    it('leaves the failure of a later step to that step, which answered it', async () => {
      failures = 0;
      const response = await fetch(`${server.url}/koa-functions/downstream`);
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual(SERVER_ERROR);
      expect(failures).toBe(0);
    });
  });

  describe('without the default error handler', () => {
    const server = serve(() => {
      const app = createKoaServer({ controllers: [KoaFunctionController], defaultErrorHandler: false });
      app.silent = true;
      return app;
    });

    it('passes the failure of a later step on once, as it is', async () => {
      failures = 0;
      const response = await fetch(`${server.url}/koa-functions/downstream`);
      expect(response.status).toBe(500);
      expect(failures).toBe(1);
    });
  });
});

// Express raises some errors before any action starts, such as the 400 of its router for a parameter that is not
// valid percent-encoding.
describe('an error that Express raises before an action starts', () => {
  @JsonController('/decoded')
  class DecodedController {
    @Get('/:name')
    get(): string {
      return 'never';
    }
  }

  describe.each([
    ['createExpressServer', () => createExpressServer({ controllers: [DecodedController] })],
    [
      'a driver without an application of yours',
      () => {
        const driver = new ExpressDriver();
        createExecutor(driver, { controllers: [DecodedController] });
        return driver.app as Application;
      },
    ],
  ])('in an application that %s creates', (_creator, create) => {
    const server = serve(create);

    it('is answered with its status, without quoting the request or showing a stack', async () => {
      const response = await fetch(`${server.url}/decoded/%E0%A4%A`);
      expect(response.status).toBe(400);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
      expect(await response.json()).toEqual(problem(400, 'URIError'));
    });
  });

  describe('in an application of its own', () => {
    let seen: unknown;
    const server = serve(() => {
      const app = useExpressServer(express(), { controllers: [DecodedController] });
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Express recognizes an error handler by its four parameters.
      app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
        seen = error;
        response.status(400).json({ handled: true });
      });
      return app;
    });

    it('goes on to the error middlewares of the application', async () => {
      const response = await fetch(`${server.url}/decoded/%E0%A4%A`);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ handled: true });
      expect(seen).toBeInstanceOf(URIError);
    });
  });
});

// A route parameter that is not valid percent-encoding is answered with a 400 on both drivers: Express's router raises
// it, and the Koa driver, whose router would keep the value as written, checks the parameters itself.
describe.each(drivers)('a route parameter that is not valid percent-encoding on %s', (_driver, create) => {
  let calls = 0;

  @JsonController('/encoded')
  class EncodedController {
    @Get('/files/*path')
    file(): unknown {
      calls += 1;
      return { file: true };
    }

    @Get('/:name')
    get(@Param('name') name: string): unknown {
      calls += 1;
      return { name };
    }
  }

  const server = serve(() => create({ controllers: [EncodedController] }));

  it.each(['/encoded/%E0%A4%A', '/encoded/files/a/%E0%A4%A'])(
    'answers %s with a 400 before the action runs, without quoting the request',
    async path => {
      calls = 0;
      const response = await fetch(`${server.url}${path}`);
      expect(response.status).toBe(400);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual(problem(400, 'URIError'));
      expect(calls).toBe(0);
    },
  );

  it('decodes a valid parameter', async () => {
    expect(await (await fetch(`${server.url}/encoded/a%20b`)).json()).toEqual({ name: 'a b' });
  });
});
