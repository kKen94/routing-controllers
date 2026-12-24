import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { Res } from '../../src/decorators/res.decorator';
import { UseAfter } from '../../src/decorators/use-after.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import { BadRequestError } from '../../src/http-error/bad-request-error';
import { HttpError } from '../../src/http-error/http-error';
import { InternalServerError } from '../../src/http-error/internal-server-error';
import { NotFoundError } from '../../src/http-error/not-found-error';
import type { ErrorFormatter } from '../../src';
import { createExpressServer, useExpressServer } from '../../src/express';
import type { ExpressErrorMiddlewareInterface, ExpressMiddlewareInterface } from '../../src/express';
import { listen } from '../utilities/listen';
import { laterRejected } from '../utilities/requests';
import { problem, SERVER_ERROR } from '../utilities/problems';

// The error handling of the Express driver (ideas of #845 and #1562): the error middlewares of the
// application run first and can answer, the default error handler answers last and never passes an error on after
// answering, and every failure of a middleware, thrown or as a rejected promise, goes on once.

interface Counting {
  url: string;
  /** The connections closed so far: with keep-alive, none closes unless the server closes it. */
  closedConnections(): number;
  close(): Promise<void>;
}

/**
 * Starts an application and counts the connections that close while it runs.
 */
async function listenCounting(app: express.Application): Promise<Counting> {
  const listening = await listen(app);
  let closed = 0;
  listening.server.on('connection', socket => {
    socket.on('close', () => {
      closed += 1;
    });
  });
  return { url: listening.url, closedConnections: () => closed, close: () => listening.close() };
}

@JsonController('/failing')
class FailingController {
  @Get('/not-found')
  notFound(): string {
    throw new NotFoundError('Nothing here');
  }

  @Get('/bad-request')
  badRequest(): string {
    throw new BadRequestError('Wrong input');
  }

  @Get('/ok')
  ok(): unknown {
    return { ok: true };
  }
}

describe('the default error handler of Express', () => {
  let server: Counting | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it('keeps the connection open after answering an error', async () => {
    server = await listenCounting(createExpressServer({ controllers: [FailingController] }));

    for (const path of ['/failing/not-found', '/failing/bad-request', '/failing/not-found', '/failing/ok']) {
      const response = await fetch(`${server.url}${path}`);
      await response.arrayBuffer();
    }
    expect(server.closedConnections()).toBe(0);
  });

  it('lets a global error middleware answer the error', async () => {
    @Middleware({ type: 'after' })
    class AnsweringErrorHandler implements ExpressErrorMiddlewareInterface {
      error(error: unknown, _request: Request, response: Response): void {
        response.status(418).json({ answeredBy: 'the application', status: (error as HttpError).httpCode });
      }
    }

    server = await listenCounting(
      createExpressServer({ controllers: [FailingController], middlewares: [AnsweringErrorHandler] }),
    );
    const response = await fetch(`${server.url}/failing/not-found`);
    expect(response.status).toBe(418);
    expect(await response.json()).toEqual({ answeredBy: 'the application', status: 404 });
    expect((await fetch(`${server.url}/failing/ok`)).status).toBe(200);
    expect(server.closedConnections()).toBe(0);
  });

  it('answers in the format of the action an error the middlewares passed on', async () => {
    const seen: unknown[] = [];

    @Middleware({ type: 'after' })
    class PassingErrorHandler implements ExpressErrorMiddlewareInterface {
      error(error: unknown, _request: Request, _response: Response, next: NextFunction): void {
        seen.push(error);
        next(error);
      }
    }

    server = await listenCounting(
      createExpressServer({ controllers: [FailingController], middlewares: [PassingErrorHandler] }),
    );
    const response = await fetch(`${server.url}/failing/bad-request`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ name: 'BadRequestError', detail: 'Wrong input' });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBeInstanceOf(BadRequestError);
  });

  it.each([
    ['a rejected promise', (): Promise<void> => Promise.reject(new HttpError(409, 'Replaced by the handler'))],
    [
      'a throw',
      (): void => {
        throw new HttpError(409, 'Replaced by the handler');
      },
    ],
  ])('passes on the failure of a global error middleware, given as %s', async (_case, fail) => {
    @Middleware({ type: 'after' })
    class FailingErrorHandler implements ExpressErrorMiddlewareInterface {
      error(): void | Promise<void> {
        return fail();
      }
    }

    server = await listenCounting(
      createExpressServer({ controllers: [FailingController], middlewares: [FailingErrorHandler] }),
    );
    const response = await fetch(`${server.url}/failing/not-found`);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ detail: 'Replaced by the handler' });
  });

  it('answers a later failure of a global middleware in the format of the action that failed first', async () => {
    @Middleware({ type: 'after', priority: 1 })
    class RecoveringErrorHandler implements ExpressErrorMiddlewareInterface {
      error(_error: unknown, _request: Request, _response: Response, next: NextFunction): void {
        next();
      }
    }

    @Middleware({ type: 'after' })
    class FailingAfterMiddleware implements ExpressMiddlewareInterface {
      use(): never {
        throw new Error('The audit log is down.');
      }
    }

    @Controller('/page')
    class PageController {
      @Get('/')
      get(): string {
        throw new Error('The page cannot be built.');
      }
    }

    server = await listenCounting(
      createExpressServer({
        controllers: [PageController, FailingController],
        middlewares: [RecoveringErrorHandler, FailingAfterMiddleware],
        development: false,
      }),
    );
    // An error that no action answers would be JSON, as the client prefers on a server of text and JSON actions.
    const response = await fetch(`${server.url}/page`, { headers: { accept: 'application/json' } });
    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toMatch(/^text\/plain/);
    expect(await response.text()).toBe('Internal Server Error');
  });

  it('gives an error to the error middleware functions of the action, which have four parameters', async () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Express recognizes an error handler by its four parameters.
    const answering = (error: unknown, _request: Request, response: Response, _next: NextFunction): void => {
      response.status(418).json({ answeredBy: 'the action', status: (error as HttpError).httpCode });
    };

    @JsonController('/functions')
    class FunctionsController {
      @Get('/before')
      @UseBefore(() => {
        throw new BadRequestError('Rejected before the action');
      }, answering)
      before(): string {
        return 'never';
      }

      @Get('/after')
      @UseAfter(answering)
      after(): string {
        throw new NotFoundError('Nothing here');
      }

      @Get('/ok')
      @UseBefore(answering)
      ok(): string {
        return 'ok';
      }
    }

    server = await listenCounting(createExpressServer({ controllers: [FunctionsController] }));
    for (const [path, status] of [
      ['before', 400],
      ['after', 404],
    ] as const) {
      const response = await fetch(`${server.url}/functions/${path}`);
      expect([response.status, await response.json()]).toEqual([418, { answeredBy: 'the action', status }]);
    }
    expect(await (await fetch(`${server.url}/functions/ok`)).json()).toBe('ok');
  });

  it('passes on the rejection of an error middleware of the action', async () => {
    class RejectingErrorHandler implements ExpressErrorMiddlewareInterface {
      error(): Promise<void> {
        return Promise.reject(new HttpError(409, 'Replaced by the handler'));
      }
    }

    @JsonController('/use-after')
    class UseAfterController {
      @Get('/')
      @UseAfter(RejectingErrorHandler)
      get(): string {
        throw new NotFoundError('Nothing here');
      }
    }

    server = await listenCounting(createExpressServer({ controllers: [UseAfterController] }));
    const response = await fetch(`${server.url}/use-after`);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ detail: 'Replaced by the handler' });
  });

  it('answers the rejection of a global middleware once, as JSON on a server of JSON actions', async () => {
    let handled = 0;

    @Middleware({ type: 'before' })
    class RejectingMiddleware implements ExpressMiddlewareInterface {
      use(): Promise<void> {
        return Promise.reject(new BadRequestError('Rejected by a global middleware'));
      }
    }

    @Middleware({ type: 'after' })
    class CountingErrorHandler implements ExpressErrorMiddlewareInterface {
      error(error: unknown, _request: Request, _response: Response, next: NextFunction): void {
        handled += 1;
        next(error);
      }
    }

    server = await listenCounting(
      createExpressServer({
        controllers: [FailingController],
        middlewares: [RejectingMiddleware, CountingErrorHandler],
        development: false,
      }),
    );
    const response = await fetch(`${server.url}/failing/ok`);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(problem(400, 'BadRequestError', 'Rejected by a global middleware'));
    expect(handled).toBe(1);
    expect((await fetch(`${server.url}/failing/ok`)).status).toBe(400);
    expect(server.closedConnections()).toBe(0);
  });

  it('answers the rejection of a @UseBefore middleware once, in the format of the action (#1562)', async () => {
    let handled = 0;

    class RejectingMiddleware implements ExpressMiddlewareInterface {
      use(): Promise<void> {
        return Promise.reject(new BadRequestError('Rejected before the action'));
      }
    }

    @Middleware({ type: 'after' })
    class CountingErrorHandler implements ExpressErrorMiddlewareInterface {
      error(error: unknown, _request: Request, _response: Response, next: NextFunction): void {
        handled += 1;
        next(error);
      }
    }

    @JsonController('/guarded')
    class GuardedController {
      @Get('/')
      @UseBefore(RejectingMiddleware)
      get(): string {
        return 'never';
      }
    }

    server = await listenCounting(
      createExpressServer({ controllers: [GuardedController], middlewares: [CountingErrorHandler] }),
    );
    for (let request = 0; request < 2; request++) {
      const response = await fetch(`${server.url}/guarded`);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ name: 'BadRequestError', detail: 'Rejected before the action' });
    }
    expect(handled).toBe(2);
    // A second pass of the error through Express would close the connection after the answer.
    expect(server.closedConnections()).toBe(0);
  });

  it('takes an answer sent through @Res() as the answer, with no error for its undefined result (#845)', async () => {
    const errors: unknown[] = [];

    @Middleware({ type: 'after' })
    class RecordingErrorHandler implements ExpressErrorMiddlewareInterface {
      error(error: unknown, _request: Request, _response: Response, next: NextFunction): void {
        errors.push(error);
        next(error);
      }
    }

    @JsonController('/manual')
    class ManualController {
      @Get('/')
      get(@Res() response: Response): undefined {
        response.json({ manual: true });
        return undefined;
      }
    }

    server = await listenCounting(
      createExpressServer({ controllers: [ManualController], middlewares: [RecordingErrorHandler] }),
    );
    const response = await fetch(`${server.url}/manual`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ manual: true });
    expect(errors).toEqual([]);
    expect(server.closedConnections()).toBe(0);
  });

  it('keeps an answer already sent when a later middleware fails', async () => {
    class FailingAfterMiddleware implements ExpressMiddlewareInterface {
      use(): void {
        throw new Error('Failed after the answer');
      }
    }

    @JsonController('/answered')
    class AnsweredController {
      @Get('/')
      @UseAfter(FailingAfterMiddleware)
      get(): unknown {
        return { answered: true };
      }
    }

    server = await listenCounting(createExpressServer({ controllers: [AnsweredController] }));
    const response = await fetch(`${server.url}/answered`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ answered: true });
    expect((await fetch(`${server.url}/answered`)).status).toBe(200);
    expect(server.closedConnections()).toBe(0);
  });

  it('passes on the errors of the routes of the application untouched', async () => {
    const app = express();
    app.get('/own', () => {
      throw new Error('An error of the application');
    });
    useExpressServer(app, { controllers: [FailingController] });
    app.use((error: Error, _request: Request, response: Response, next: NextFunction) => {
      // The recipe of the Express guide: once the headers are sent, only the default handler can close the response.
      if (response.headersSent) {
        next(error);
        return;
      }
      response.status(503).send(`handled by the application: ${error.message}`);
    });

    server = await listenCounting(app);
    const own = await fetch(`${server.url}/own`);
    expect(own.status).toBe(503);
    expect(await own.text()).toBe('handled by the application: An error of the application');
    // The errors of the actions are still answered by routing-controllers.
    expect((await fetch(`${server.url}/failing/not-found`)).status).toBe(404);
  });

  it.each(['route', 'router'])(
    'answers an action that fails with %p as a fault of the server, instead of skipping to other routes',
    async value => {
      @JsonController('/skipping')
      class SkippingController {
        @Get('/')
        skip(): Promise<string> {
          // Express reads next('route') and next('router') as instructions, not as errors.
          return laterRejected(value);
        }
      }

      const failures: unknown[] = [];
      const errorFormatter: ErrorFormatter = (error, _action, response) => {
        failures.push(error);
        return response;
      };
      const app = createExpressServer({ controllers: [SkippingController], errorFormatter });
      app.get('/skipping', (_request: Request, response: Response) => {
        response.send('another route');
      });

      server = await listenCounting(app);
      const response = await fetch(`${server.url}/skipping`);
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual(SERVER_ERROR);
      expect(failures).toEqual([new InternalServerError('Internal Server Error')]);
    },
  );

  it('passes every error on when it is off', async () => {
    const app = express();
    useExpressServer(app, { controllers: [FailingController], defaultErrorHandler: false });
    app.use((error: unknown, _request: Request, response: Response, next: NextFunction) => {
      if (response.headersSent) {
        next(error);
        return;
      }
      response.status(599).json({ handledByTheApplication: error instanceof NotFoundError });
    });

    server = await listenCounting(app);
    const response = await fetch(`${server.url}/failing/not-found`);
    expect(response.status).toBe(599);
    expect(await response.json()).toEqual({ handledByTheApplication: true });
  });
});
