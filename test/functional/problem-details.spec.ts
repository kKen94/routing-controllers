import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import Koa from 'koa';
import { ContentType } from '../../src/decorators/content-type.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { createExecutor } from '../../src/driver/create-executor';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { OnUndefined } from '../../src/decorators/on-undefined.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { HttpError } from '../../src/http-error/http-error';
import { UnauthorizedError } from '../../src/http-error/unauthorized-error';
import type { ErrorFormatter } from '../../src/index';
import { createExpressServer, notFoundHandler, useExpressServer } from '../../src/express';
import { createKoaServer, KoaDriver, useKoaServer } from '../../src/koa';
import { drivers } from '../utilities/drivers';
import { listen, serve } from '../utilities/listen';
import { PROBLEM_JSON, problem, SERVER_ERROR } from '../utilities/problems';

// The default error body is a problem details object of RFC 9457, sent as application/problem+json, on every path of
// both drivers: the errors of the actions and of their parameters, those of the global middlewares and of the routers,
// which no action answers, and the requests that no route matches. The format of the errors that no action answers
// follows the actions of the server: JSON when they are all JSON, text when none is, and the Accept header of the
// request when there are both.

/**
 * A global middleware that refuses the requests without a token, before any action.
 */
function tokenMiddleware(driver: 'express' | 'koa'): new () => object {
  @Middleware({ type: 'before' })
  class TokenMiddleware {
    use(...args: unknown[]): unknown {
      const headers = (driver === 'koa' ? (args[0] as Koa.Context).headers : (args[0] as Request).headers) as Record<
        string,
        unknown
      >;
      if (headers['x-token'] === undefined) throw new UnauthorizedError('A token is required.');
      return driver === 'koa' ? (args[1] as () => Promise<void>)() : (args[2] as () => void)();
    }
  }
  return TokenMiddleware;
}

@JsonController('/json')
class JsonActions {
  @Get('/')
  get(): unknown {
    return { json: true };
  }

  // An action of a JSON controller is a JSON action whatever its responses are.
  @Get('/export')
  @ContentType('text/csv')
  export(): string {
    return 'json,true';
  }
}

@Controller('/text')
class TextActions {
  @Get('/')
  get(): string {
    return 'text';
  }
}

/**
 * The status, the media type, the Vary header and the body of a response, read as JSON or as text by its media type.
 */
async function answer(response: Promise<globalThis.Response> | globalThis.Response): Promise<{
  status: number;
  type: string | null;
  vary: string | null;
  body: unknown;
}> {
  const sent = await response;
  const type = sent.headers.get('content-type');
  const text = await sent.text();
  return {
    status: sent.status,
    type,
    vary: sent.headers.get('vary'),
    body: type?.includes('json') === true ? JSON.parse(text) : text,
  };
}

const UNAUTHORIZED = problem(401, 'UnauthorizedError', 'A token is required.');

describe.each(drivers)('the errors that no action answers on %s', (driver, create) => {
  describe('on a server whose actions are all JSON', () => {
    const server = serve(() => create({ controllers: [JsonActions], middlewares: [tokenMiddleware(driver)] }));

    it('are problem details, whatever the request accepts, and do not vary with it', async () => {
      for (const accept of ['*/*', 'text/plain', 'text/html']) {
        expect(await answer(fetch(`${server.url}/json`, { headers: { accept } }))).toEqual({
          status: 401,
          type: PROBLEM_JSON,
          vary: null,
          body: UNAUTHORIZED,
        });
      }
    });
  });

  describe('on a server whose actions are all text', () => {
    const server = serve(() => create({ controllers: [TextActions], middlewares: [tokenMiddleware(driver)] }));

    it('are text, whatever the request accepts, and do not vary with it', async () => {
      for (const accept of ['*/*', 'application/json']) {
        expect(await answer(fetch(`${server.url}/text`, { headers: { accept } }))).toEqual({
          status: 401,
          type: 'text/plain; charset=utf-8',
          vary: null,
          body: 'A token is required.',
        });
      }
    });
  });

  describe('on a server with both', () => {
    const server = serve(() =>
      create({ controllers: [JsonActions, TextActions], middlewares: [tokenMiddleware(driver)] }),
    );

    it('are text when the request prefers text/plain, and vary with its Accept header', async () => {
      for (const accept of ['text/plain', 'text/*', 'text/plain, application/json;q=0.5']) {
        expect(await answer(fetch(`${server.url}/json`, { headers: { accept } }))).toEqual({
          status: 401,
          type: 'text/plain; charset=utf-8',
          vary: 'Accept',
          body: 'A token is required.',
        });
      }
    });

    it('are problem details for any other request, which RFC 9457 allows', async () => {
      for (const accept of ['*/*', 'application/json', 'application/problem+json', 'text/html', 'image/png']) {
        expect(await answer(fetch(`${server.url}/text`, { headers: { accept } }))).toEqual({
          status: 401,
          type: PROBLEM_JSON,
          vary: 'Accept',
          body: UNAUTHORIZED,
        });
      }
    });
  });
});

describe.each(drivers)('the 400 of a route parameter that is not valid percent-encoding on %s', (_driver, create) => {
  @JsonController('/json-names')
  class JsonNames {
    @Get('/:name')
    get(@Param('name') name: string): unknown {
      return { name };
    }
  }

  @Controller('/text-names')
  class TextNames {
    @Get('/:name')
    get(@Param('name') name: string): string {
      return name;
    }
  }

  const server = serve(() => create({ controllers: [JsonNames, TextNames] }));

  it('takes the format that the request accepts on a server with both kinds of actions', async () => {
    expect(await answer(fetch(`${server.url}/json-names/%E0%A4%A`, { headers: { accept: 'text/plain' } }))).toEqual({
      status: 400,
      type: 'text/plain; charset=utf-8',
      vary: 'Accept',
      body: 'Bad Request',
    });
    for (const accept of ['*/*', 'application/json, text/plain;q=0.9', 'application/problem+json, text/plain;q=0.9']) {
      expect(await answer(fetch(`${server.url}/text-names/%E0%A4%A`, { headers: { accept } }))).toEqual({
        status: 400,
        type: PROBLEM_JSON,
        vary: 'Accept',
        body: problem(400, 'URIError'),
      });
    }
  });
});

describe.each(drivers)('the status of an HttpError on %s', (_driver, create) => {
  @JsonController('/statuses')
  class JsonStatuses {
    @Get('/:code')
    get(@Param('code') code: number): never {
      throw new HttpError(code, 'The message of the error.');
    }
  }

  @Controller('/text-statuses')
  class TextStatuses {
    @Get('/:code')
    get(@Param('code') code: number): never {
      throw new HttpError(code, 'The message of the error.');
    }
  }

  const server = serve(() => create({ controllers: [JsonStatuses, TextStatuses] }));

  it.each([400, 404, 499, 500, 503, 599])('is the status of the response for %s, an error status', async code => {
    const json = await answer(fetch(`${server.url}/statuses/${String(code)}`));
    expect(json).toEqual({
      status: code,
      type: PROBLEM_JSON,
      vary: null,
      body: problem(code, 'HttpError', 'The message of the error.'),
    });
    const text = await answer(fetch(`${server.url}/text-statuses/${String(code)}`));
    expect([text.status, text.body]).toEqual([code, 'The message of the error.']);
  });

  it.each([100, 200, 204, 302, 304, 399, 600, 999])(
    'gives a 500 that says nothing of the error for %s, which would send it as no error',
    async code => {
      expect(await answer(fetch(`${server.url}/statuses/${String(code)}`))).toEqual({
        status: 500,
        type: PROBLEM_JSON,
        vary: null,
        body: SERVER_ERROR,
      });
      const text = await answer(fetch(`${server.url}/text-statuses/${String(code)}`));
      expect([text.status, text.body]).toEqual([500, 'Internal Server Error']);
    },
  );

  it('leaves out the title of a status without a reason phrase, and a detail that repeats the title', async () => {
    @JsonController('/titles')
    class Titles {
      @Get('/teapot')
      teapot(): never {
        throw new HttpError(418, 'Short and stout.');
      }

      @Get('/repeated')
      repeated(): never {
        throw new HttpError(404, 'Not Found');
      }

      @Get('/empty')
      empty(): never {
        throw new HttpError(409);
      }
    }

    const titled = await listen(create({ controllers: [Titles] }));
    try {
      expect((await answer(fetch(`${titled.url}/titles/teapot`))).body).toEqual({
        type: 'about:blank',
        status: 418,
        detail: 'Short and stout.',
        name: 'HttpError',
      });
      expect((await answer(fetch(`${titled.url}/titles/repeated`))).body).toEqual(problem(404, 'HttpError'));
      expect((await answer(fetch(`${titled.url}/titles/empty`))).body).toEqual(problem(409, 'HttpError'));
    } finally {
      await titled.close();
    }
  });

  it('shows the error of a status that is no error status in development mode, with the status 500', async () => {
    const development = await listen(create({ controllers: [JsonStatuses], development: true }));
    try {
      expect((await answer(fetch(`${development.url}/statuses/302`))).body).toEqual({
        ...problem(500, 'HttpError', 'The message of the error.'),
        stack: expect.stringContaining('HttpError') as unknown,
      });
    } finally {
      await development.close();
    }
  });
});

describe('the requests that Koa leaves without an answer, on a server that createKoaServer creates', () => {
  @JsonController('/koa')
  class KoaActions {
    @Get('/users')
    users(): unknown {
      return [];
    }

    @Post('/users')
    create(): unknown {
      return { created: true };
    }

    @Get('/nothing')
    @OnUndefined(404)
    nothing(): undefined {
      return undefined;
    }
  }

  const server = serve(() => createKoaServer({ controllers: [KoaActions] }));

  it('answers a path that no route matches with the problem details of a 404', async () => {
    const response = await fetch(`${server.url}/koa/missing`);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await answer(response)).toEqual({
      status: 404,
      type: PROBLEM_JSON,
      vary: null,
      body: problem(404, 'NotFoundError'),
    });
  });

  it('answers a method that the route does not take with the problem details of a 405, and its Allow header', async () => {
    const response = await fetch(`${server.url}/koa/users`, { method: 'DELETE' });
    expect(response.headers.get('allow')).toBe('HEAD, GET, POST');
    expect(await answer(response)).toEqual({
      status: 405,
      type: PROBLEM_JSON,
      vary: null,
      body: problem(405, 'MethodNotAllowedError'),
    });
  });

  it('answers a method that the router does not implement with the problem details of a 501', async () => {
    const response = await fetch(`${server.url}/koa/users`, { method: 'PROPFIND' });
    expect(response.headers.get('allow')).toBe('HEAD, GET, POST');
    expect(await answer(response)).toEqual({
      status: 501,
      type: PROBLEM_JSON,
      vary: null,
      body: problem(501, 'HttpError'),
    });
  });

  it('answers a bare 405 that a middleware of the application leaves, without an Allow header', async () => {
    @Middleware({ type: 'before' })
    class ClosedMiddleware {
      use(context: Koa.Context, next: Koa.Next): Promise<unknown> {
        if (context.path !== '/koa/closed') return next();
        context.status = 405;
        return Promise.resolve();
      }
    }
    const own = await listen(createKoaServer({ controllers: [KoaActions], middlewares: [ClosedMiddleware] }));
    try {
      const response = await fetch(`${own.url}/koa/closed`);
      expect(response.headers.get('allow')).toBeNull();
      expect(await answer(response)).toEqual({
        status: 405,
        type: PROBLEM_JSON,
        vary: null,
        body: problem(405, 'MethodNotAllowedError'),
      });
    } finally {
      await own.close();
    }
  });

  it('leaves the answers of the routes alone: an OPTIONS request, and an empty 404 of an action', async () => {
    const options = await fetch(`${server.url}/koa/users`, { method: 'OPTIONS' });
    expect([options.status, options.headers.get('allow'), await options.text()]).toEqual([200, 'HEAD, GET, POST', '']);
    const nothing = await fetch(`${server.url}/koa/nothing`);
    expect([nothing.status, await nothing.text()]).toEqual([404, '']);
  });

  it('answers in text on a server whose actions are all text, with the reason phrase that Koa sends', async () => {
    const text = await listen(createKoaServer({ controllers: [TextActions] }));
    try {
      const inText = { type: 'text/plain; charset=utf-8', vary: null };
      expect(await answer(fetch(`${text.url}/missing`))).toEqual({ status: 404, ...inText, body: 'Not Found' });
      const url = `${text.url}/text`;
      expect(await answer(fetch(url, { method: 'DELETE' }))).toEqual({
        status: 405,
        ...inText,
        body: 'Method Not Allowed',
      });
      expect(await answer(fetch(url, { method: 'PROPFIND' }))).toEqual({
        status: 501,
        ...inText,
        body: 'Not Implemented',
      });
    } finally {
      await text.close();
    }
  });

  it('gives the 404 to the errorFormatter, and leaves it to Koa without the default error handler', async () => {
    const formatter = jest.fn<ReturnType<ErrorFormatter>, Parameters<ErrorFormatter>>((_error, _action, response) => ({
      ...response,
      body: { missing: true },
    }));
    const formatted = await listen(createKoaServer({ controllers: [KoaActions], errorFormatter: formatter }));
    const unhandled = await listen(createKoaServer({ controllers: [KoaActions], defaultErrorHandler: false }));
    try {
      expect(await answer(fetch(`${formatted.url}/missing`))).toEqual({
        status: 404,
        type: PROBLEM_JSON,
        vary: null,
        body: { missing: true },
      });
      expect(formatter).toHaveBeenCalledTimes(1);
      // The formatter receives the headers of the error with it.
      await fetch(`${formatted.url}/koa/users`, { method: 'DELETE' });
      expect(formatter.mock.lastCall?.[2]).toEqual({
        status: 405,
        headers: { Allow: 'HEAD, GET, POST', 'Content-Type': 'application/problem+json' },
        body: problem(405, 'MethodNotAllowedError'),
      });
      await fetch(`${formatted.url}/koa/users`, { method: 'PROPFIND' });
      expect(formatter.mock.lastCall?.[2]).toEqual({
        status: 501,
        headers: { Allow: 'HEAD, GET, POST', 'Content-Type': 'application/problem+json' },
        body: problem(501, 'HttpError'),
      });
      expect(await answer(fetch(`${unhandled.url}/missing`))).toEqual({
        status: 404,
        type: 'text/plain; charset=utf-8',
        vary: null,
        body: 'Not Found',
      });
    } finally {
      await formatted.close();
      await unhandled.close();
    }
  });

  it('is left to the application with useKoaServer', async () => {
    const own = await listen(useKoaServer(new Koa(), { controllers: [KoaActions] }));
    try {
      expect(await answer(fetch(`${own.url}/missing`))).toEqual({
        status: 404,
        type: 'text/plain; charset=utf-8',
        vary: null,
        body: 'Not Found',
      });
    } finally {
      await own.close();
    }
  });

  it('answers them in an application of your own that asks its driver to', async () => {
    const app = new Koa();
    const driver = new KoaDriver(app);
    driver.answerUnmatchedRequests();
    createExecutor(driver, { controllers: [KoaActions] });
    const own = await listen(app);
    try {
      expect(await answer(fetch(`${own.url}/missing`))).toEqual({
        status: 404,
        type: PROBLEM_JSON,
        vary: null,
        body: problem(404, 'NotFoundError'),
      });
    } finally {
      await own.close();
    }
  });
});

describe('notFoundHandler on Express', () => {
  @JsonController('/express')
  class ExpressActions {
    @Get('/users')
    users(): unknown {
      return [];
    }
  }

  it('answers the requests that nothing answered with the problem details of a 404', async () => {
    const app = createExpressServer({ controllers: [ExpressActions] });
    // A route that the application registers after the server still answers.
    app.get('/health', (_request, response) => {
      response.json({ healthy: true });
    });
    app.use(notFoundHandler());
    const server = await listen(app);
    try {
      expect(await (await fetch(`${server.url}/health`)).json()).toEqual({ healthy: true });
      expect(await (await fetch(`${server.url}/express/users`)).json()).toEqual([]);
      const response = await fetch(`${server.url}/express/missing?token=secret`);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(await answer(response)).toEqual({
        status: 404,
        type: PROBLEM_JSON,
        vary: null,
        body: problem(404, 'NotFoundError'),
      });
    } finally {
      await server.close();
    }
  });

  it('shapes the 404 with the errorFormatter it receives', async () => {
    const errorFormatter: ErrorFormatter = (error, action, response) => ({
      ...response,
      body: { ...(response.body as object), path: (action.request as Request).path, message: (error as Error).message },
    });
    const app = useExpressServer(express(), { controllers: [ExpressActions], errorFormatter });
    app.use(notFoundHandler({ errorFormatter }));
    const server = await listen(app);
    try {
      expect((await answer(fetch(`${server.url}/elsewhere`))).body).toEqual({
        ...problem(404, 'NotFoundError'),
        path: '/elsewhere',
        message: 'Not Found',
      });
    } finally {
      await server.close();
    }
  });

  it('leaves a response under way to the steps that write it', async () => {
    const app = express();
    app.use((_request: Request, response: Response, next: NextFunction) => {
      response.status(200).write('started');
      next();
      setImmediate(() => response.end(', then ended'));
    });
    app.use(notFoundHandler());
    app.use((_request: Request, response: Response) => {
      response.write(', went on');
    });
    const server = await listen(app);
    try {
      const response = await fetch(`${server.url}/anything`);
      expect([response.status, await response.text()]).toEqual([200, 'started, went on, then ended']);
    } finally {
      await server.close();
    }
  });

  it('stops at startup with an errorFormatter that is no function', () => {
    expect(() => notFoundHandler({ errorFormatter: 'json' as unknown as ErrorFormatter })).toThrow(
      new TypeError('The errorFormatter option must be a function.'),
    );
  });
});
