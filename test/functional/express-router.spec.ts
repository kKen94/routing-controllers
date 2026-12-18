import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { createExpressRouter, createExpressServer, useExpressServer } from '../../src/express';
import type { ExpressMiddlewareInterface } from '../../src/express';
import { serve } from '../utilities/listen';
import { problem, SERVER_ERROR } from '../utilities/problems';

// #1352: routing-controllers as an Express router that an application mounts, among its own routes and middlewares.

const visits: string[] = [];

@Middleware({ type: 'before' })
class VisitMiddleware implements ExpressMiddlewareInterface {
  use(request: Request, _response: Response, next: NextFunction): void {
    visits.push(request.originalUrl);
    next();
  }
}

@JsonController('/users')
class UserController {
  @Get('/')
  list(): unknown {
    return [{ id: 1 }];
  }

  @Get('/:id')
  get(@Param('id') id: number): unknown {
    return { id };
  }

  @Get('/:id/fail')
  fail(): never {
    throw new Error('The database at 10.0.0.7 is down.');
  }
}

@JsonController('/members')
class MemberController {
  @Get('/')
  list(@Param('tenantId') tenantId: string): unknown {
    return { tenantId };
  }
}

@JsonController('/orders')
class OrderController {
  @Get('/')
  list(): unknown {
    return [{ order: 7 }];
  }
}

describe('a router of routing-controllers without options', () => {
  const server = serve(() => {
    const app = express();
    app.use('/api', createExpressRouter());
    app.get('/api/health', (_request: Request, response: Response) => {
      response.json({ healthy: true });
    });
    return app;
  });

  it('lets every request go on to the application', async () => {
    const response = await fetch(`${server.url}/api/health`);
    expect([response.status, await response.json()]).toEqual([200, { healthy: true }]);
  });
});

describe('a router of routing-controllers mounted by an application', () => {
  let fallbacks: string[] = [];
  let appErrors: unknown[] = [];

  const server = serve(() => {
    const app = express();
    app.use('/broken', (_request: Request, _response: Response, next: NextFunction) => {
      next(new Error('The application failed before the router.'));
    });
    app.use('/api', createExpressRouter({ controllers: [UserController], middlewares: [VisitMiddleware] }));
    app.use('/tenants/:tenantId', createExpressRouter({ controllers: [MemberController] }));
    app.use('/api', createExpressRouter({ controllers: [OrderController], routePrefix: '/v2' }));
    app.get('/health', (_request: Request, response: Response) => {
      response.json({ healthy: true });
    });
    app.use((request: Request, response: Response) => {
      fallbacks.push(request.originalUrl);
      response.status(404).json({ fallback: true });
    });
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Express recognizes an error handler by its four parameters.
    app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
      appErrors.push(error);
      response.status(500).json({ application: true });
    });
    return app;
  });

  beforeEach(() => {
    visits.length = 0;
    fallbacks = [];
    appErrors = [];
  });

  it('answers the actions under the mount path, with the global middlewares of its options', async () => {
    expect(await (await fetch(`${server.url}/api/users`)).json()).toEqual([{ id: 1 }]);
    expect(await (await fetch(`${server.url}/api/users/42`)).json()).toEqual({ id: 42 });
    expect(visits).toEqual(['/api/users', '/api/users/42']);
    expect(fallbacks).toEqual([]);
  });

  it('gives the actions the parameters of the mount path', async () => {
    expect(await (await fetch(`${server.url}/tenants/acme/members`)).json()).toEqual({ tenantId: 'acme' });
  });

  it('takes a route prefix under the mount path, and lets a second router share the mount path', async () => {
    expect(await (await fetch(`${server.url}/api/v2/orders`)).json()).toEqual([{ order: 7 }]);
    expect(fallbacks).toEqual([]);
  });

  it('passes the requests that no action answers on to the application', async () => {
    expect(await (await fetch(`${server.url}/health`)).json()).toEqual({ healthy: true });
    const response = await fetch(`${server.url}/api/nothing`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ fallback: true });
    expect(fallbacks).toEqual(['/api/nothing']);
    expect(visits).toEqual(['/api/nothing']);
  });

  it('answers the errors of its own steps, without quoting the request', async () => {
    const failed = await fetch(`${server.url}/api/users/42/fail`);
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual(SERVER_ERROR);
    const undecodable = await fetch(`${server.url}/api/users/%E0%A4%A`);
    expect(undecodable.status).toBe(400);
    expect(await undecodable.json()).toEqual(problem(400, 'URIError'));
    expect(appErrors).toEqual([]);
  });

  it('leaves the errors of the application to the application', async () => {
    const response = await fetch(`${server.url}/broken`);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ application: true });
    expect(appErrors).toEqual([new Error('The application failed before the router.')]);
  });
});

describe('a router of the application, given to useExpressServer', () => {
  let fallbacks = 0;

  const server = serve(() => {
    const app = express();
    const router = express.Router({ caseSensitive: true });
    useExpressServer(router, { controllers: [UserController] });
    app.use('/api', router);
    app.use((_request: Request, response: Response) => {
      fallbacks += 1;
      response.status(404).json({ fallback: true });
    });
    return app;
  });

  it('holds the actions with the options of the router, and ends the requests they answer', async () => {
    expect(await (await fetch(`${server.url}/api/users/7`)).json()).toEqual({ id: 7 });
    expect(fallbacks).toBe(0);
    expect((await fetch(`${server.url}/api/USERS/7`)).status).toBe(404);
    expect(fallbacks).toBe(1);
  });
});

describe('the X-Powered-By header on Express', () => {
  const created = serve(() => createExpressServer({ controllers: [UserController] }));
  const reenabled = serve(() => createExpressServer({ controllers: [UserController] }).enable('x-powered-by'));
  const own = serve(() => useExpressServer(express(), { controllers: [UserController] }));

  it('is not sent by an application that createExpressServer makes', async () => {
    const response = await fetch(`${created.url}/users/7`);
    expect(response.status).toBe(200);
    expect(response.headers.has('x-powered-by')).toBe(false);
  });

  it('is sent again once the application turns it on', async () => {
    expect((await fetch(`${reenabled.url}/users/7`)).headers.get('x-powered-by')).toBe('Express');
  });

  it('is left to the setting of an application given to useExpressServer', async () => {
    expect((await fetch(`${own.url}/users/7`)).headers.get('x-powered-by')).toBe('Express');
  });
});
