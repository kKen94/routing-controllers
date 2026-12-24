import { IsString } from '@kken94/class-validator';
import koaCors from '@koa/cors';
import cors from 'cors';
import express from 'express';
import Koa from 'koa';
import type { Context, Next } from 'koa';
import multer from 'multer';
import type { StorageEngine } from 'multer';
import { Authorized } from '../../src/decorators/authorized.decorator';
import { Body } from '../../src/decorators/body.decorator';
import { BodyParam } from '../../src/decorators/body-param.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { QueryParam } from '../../src/decorators/query-param.decorator';
import { UploadedFile } from '../../src/decorators/uploaded-file.decorator';
import { UseAfter } from '../../src/decorators/use-after.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import { BadRequestError } from '../../src/http-error/bad-request-error';
import { UnauthorizedError } from '../../src/http-error/unauthorized-error';
import type { Action, AnyClass } from '../../src/index';
import { createExpressServer, useExpressServer } from '../../src/express';
import type { ExpressErrorMiddlewareInterface, ExpressMiddlewareInterface } from '../../src/express';
import { createKoaServer, useKoaServer } from '../../src/koa';
import type { KoaMiddlewareInterface } from '../../src/koa';
import { drivers, uploadDrivers } from '../utilities/drivers';
import { Listening, listen, serve } from '../utilities/listen';
import { PROBLEM_JSON, problem, SERVER_ERROR } from '../utilities/problems';

// The request pipeline of both drivers: the order of the per-action chain (#697), the body of requests without one,
// body parser errors, rejected middlewares (#1562), failing global middlewares, requests that two routes match, the
// query parser and the cors option.

class CreateUser {
  @IsString()
  name: string;
}

/**
 * A multer storage engine that counts the files it receives, records them in the calls, and keeps them in memory.
 */
function countingStorage(counter: { files: number }, calls: string[] = []): StorageEngine {
  const memory = multer.memoryStorage();
  return {
    _handleFile(request, file, callback) {
      counter.files += 1;
      calls.push('upload');
      memory._handleFile(request, file, callback);
    },
    _removeFile(request, file, callback) {
      memory._removeFile(request, file, callback);
    },
  };
}

/**
 * A class middleware of the given driver that records its calls; with `global`, a global before-middleware.
 */
function recordingMiddleware(driver: string, calls: string[], name: string, global = false): AnyClass {
  if (driver === 'express') {
    class RecordingExpressMiddleware implements ExpressMiddlewareInterface {
      use(_request: unknown, _response: unknown, next: () => void): void {
        calls.push(name);
        next();
      }
    }
    if (global) Middleware({ type: 'before' })(RecordingExpressMiddleware);
    return RecordingExpressMiddleware;
  }
  class RecordingKoaMiddleware implements KoaMiddlewareInterface {
    use(_context: unknown, next: () => Promise<unknown>): Promise<unknown> {
      calls.push(name);
      return next();
    }
  }
  if (global) Middleware({ type: 'before' })(RecordingKoaMiddleware);
  return RecordingKoaMiddleware;
}

/**
 * A class middleware of the given driver whose promise rejects.
 */
function rejectingMiddleware(driver: string): AnyClass {
  if (driver === 'express') {
    class RejectingExpressMiddleware implements ExpressMiddlewareInterface {
      use(): Promise<void> {
        return Promise.reject(new BadRequestError('Rejected before the action'));
      }
    }
    return RejectingExpressMiddleware;
  }
  class RejectingKoaMiddleware implements KoaMiddlewareInterface {
    use(): Promise<unknown> {
      return Promise.reject(new BadRequestError('Rejected before the action'));
    }
  }
  return RejectingKoaMiddleware;
}

/**
 * A global middleware of the given driver that fails as an authentication middleware does, by throwing an HttpError
 * or by returning a promise that rejects with one.
 */
function failingGlobalMiddleware(driver: string, how: 'throws' | 'rejects'): AnyClass {
  const fail = (): Promise<never> => {
    const error = new UnauthorizedError('A token is required.');
    if (how === 'rejects') return Promise.reject(error);
    throw error;
  };
  if (driver === 'express') {
    @Middleware({ type: 'before' })
    class FailingExpressMiddleware implements ExpressMiddlewareInterface {
      use(): Promise<never> {
        return fail();
      }
    }
    return FailingExpressMiddleware;
  }
  @Middleware({ type: 'before' })
  class FailingKoaMiddleware implements KoaMiddlewareInterface {
    use(): Promise<never> {
      return fail();
    }
  }
  return FailingKoaMiddleware;
}

/**
 * A global after middleware of the given driver that records its call.
 */
function recordingAfterMiddleware(driver: string, calls: string[]): AnyClass {
  if (driver === 'express') {
    @Middleware({ type: 'after' })
    class RecordingExpressAfter implements ExpressMiddlewareInterface {
      use(_request: unknown, _response: unknown, next: () => void): void {
        calls.push('global after');
        next();
      }
    }
    return RecordingExpressAfter;
  }
  @Middleware({ type: 'after' })
  class RecordingKoaAfter implements KoaMiddlewareInterface {
    async use(_context: unknown, next: () => Promise<unknown>): Promise<void> {
      calls.push('global after');
      await next();
    }
  }
  return RecordingKoaAfter;
}

/**
 * Waits until the calls reach the given number, for the steps that run after the response is out.
 */
async function callsReach(calls: string[], count: number): Promise<void> {
  for (let turn = 0; turn < 100 && calls.length < count; turn += 1) {
    await new Promise(resolve => setImmediate(resolve));
  }
}

function upload(url: string, headers: Record<string, string> = {}): Promise<Response> {
  const form = new FormData();
  form.append('file', new Blob(['hello']), 'hello.txt');
  return fetch(url, { method: 'POST', body: form, headers });
}

function postJson(url: string, body: string, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/json', ...headers } });
}

describe.each(uploadDrivers)('the per-action chain on %s', (driver, create) => {
  let server: Listening;
  const calls: string[] = [];
  const counter = { files: 0 };

  beforeAll(async () => {
    const recording = recordingMiddleware(driver, calls, 'use-before');
    const globalRecording = recordingMiddleware(driver, calls, 'global-before', true);

    @JsonController('/chain')
    class ChainController {
      @Post('/upload')
      @Authorized()
      @UseBefore(recording)
      upload(@UploadedFile('file', { options: { storage: countingStorage(counter, calls) } }) file: unknown): unknown {
        calls.push('action');
        return { received: file !== undefined };
      }

      @Post('/body')
      @Authorized()
      body(@BodyParam('name') name: string): unknown {
        return { name };
      }
    }

    server = await listen(
      create({
        controllers: [ChainController],
        middlewares: [globalRecording],
        // The checker reads the parsed body: the body parser runs before it.
        authorizationChecker: (action: Action) => {
          calls.push('authorization');
          const request = action.request as {
            headers: Record<string, string | undefined>;
            body?: { token?: string };
          };
          return request.headers['x-allow'] === 'yes' || request.body?.token === 'yes';
        },
      }),
    );
  });

  afterAll(() => server.close());

  beforeEach(() => {
    calls.length = 0;
    counter.files = 0;
  });

  it('never runs the @UseBefore middlewares, nor the uploads, of an unauthorized request', async () => {
    const response = await upload(`${server.url}/chain/upload`);
    expect(response.status).toBe(401);
    expect(calls).toEqual(['global-before', 'authorization']);
    expect(counter.files).toBe(0);
  });

  it('runs the global middlewares, the authorization, the uploads, the @UseBefore middlewares, then the action', async () => {
    const response = await upload(`${server.url}/chain/upload`, { 'x-allow': 'yes' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
    expect(calls).toEqual(['global-before', 'authorization', 'upload', 'use-before', 'action']);
    expect(counter.files).toBe(1);
  });

  it('parses the body before the authorization check', async () => {
    const response = await postJson(`${server.url}/chain/body`, JSON.stringify({ token: 'yes', name: 'Ada' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: 'Ada' });
  });
});

describe.each(drivers)('request bodies on %s', (driver, create) => {
  let server: Listening;

  beforeAll(async () => {
    @JsonController('/bodies')
    class BodyController {
      @Post('/user')
      user(@Body() user: CreateUser): unknown {
        return user;
      }

      @Post('/required-param')
      requiredParam(@BodyParam('name', { required: true }) name: string): unknown {
        return { name };
      }

      @Post('/optional-param')
      optionalParam(@BodyParam('name', { required: false }) name: string): unknown {
        return { name: name ?? null };
      }

      @Post('/small')
      small(@Body({ options: driver === 'express' ? { limit: 10 } : { jsonLimit: 10 } }) user: CreateUser): unknown {
        return user;
      }
    }

    server = await listen(create({ controllers: [BodyController] }));
  });

  afterAll(() => server.close());

  it('validates the body of a POST that has none', async () => {
    const response = await fetch(`${server.url}/bodies/user`, { method: 'POST' });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ name: 'ParamValidationError' });
  });

  it('answers a required @BodyParam of a POST without a body with a 400', async () => {
    const response = await fetch(`${server.url}/bodies/required-param`, { method: 'POST' });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ name: 'ParamRequiredError' });
  });

  it('gives an optional @BodyParam of a POST without a body no value', async () => {
    const response = await fetch(`${server.url}/bodies/optional-param`, { method: 'POST' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: null });
  });

  it('answers a body that cannot be parsed with a 400 in the format of the action', async () => {
    const response = await postJson(`${server.url}/bodies/user`, '{"name": ');
    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
    expect(await response.json()).toMatchObject({
      name: 'BadRequestError',
      detail: 'The request body cannot be parsed.',
    });
  });

  it('answers a body in an encoding the parser cannot read with its 4xx status, in the format of the action', async () => {
    const response = await postJson(`${server.url}/bodies/user`, '{"name":"Ada"}', { 'content-encoding': 'klingon' });
    expect(response.status).toBe(415);
    expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
    expect(await response.json()).toMatchObject({ detail: 'The request body cannot be read.' });
  });

  it('answers a body over the limit with a 413 in the format of the action', async () => {
    const response = await postJson(`${server.url}/bodies/small`, JSON.stringify({ name: 'A name too long' }));
    expect(response.status).toBe(413);
    expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
    expect(await response.json()).toMatchObject({
      name: 'PayloadTooLargeError',
      detail: 'The request body is too large.',
    });
  });
});

describe.each(drivers)('a body parser fault of the server on %s', (driver, create) => {
  // A global middleware that sets an encoding on the request stream, which the body parsers refuse with a 500: the
  // fault is the server's, not the client's.
  function encodingMiddleware(): AnyClass {
    if (driver === 'express') {
      @Middleware({ type: 'before' })
      class ExpressEncodingMiddleware implements ExpressMiddlewareInterface {
        use(request: express.Request, _response: express.Response, next: express.NextFunction): void {
          request.setEncoding('utf8');
          next();
        }
      }
      return ExpressEncodingMiddleware;
    }
    @Middleware({ type: 'before' })
    class KoaEncodingMiddleware implements KoaMiddlewareInterface {
      use(context: Koa.Context, next: Koa.Next): Promise<unknown> {
        context.req.setEncoding('utf8');
        return next();
      }
    }
    return KoaEncodingMiddleware;
  }

  @JsonController('/encoded')
  class EncodedBodyController {
    @Post('/user')
    user(@Body() user: CreateUser): unknown {
      return user;
    }
  }

  const server = serve(() => create({ controllers: [EncodedBodyController], middlewares: [encodingMiddleware()] }));

  it('answers it with the generic 500, without the message of the parser', async () => {
    const response = await postJson(`${server.url}/encoded/user`, '{"name":"Ada"}');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(SERVER_ERROR);
  });
});

describe.each(drivers)('a rejected @UseBefore middleware on %s', (driver, create) => {
  let server: Listening;

  afterEach(() => server.close());

  function defineController(): AnyClass {
    @JsonController('/rejected')
    class RejectedController {
      @Get('/')
      @UseBefore(rejectingMiddleware(driver))
      get(): string {
        return 'never';
      }
    }
    return RejectedController;
  }

  it('is answered once, in the format of the action', async () => {
    server = await listen(create({ controllers: [defineController()] }));
    const response = await fetch(`${server.url}/rejected`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ name: 'BadRequestError', detail: 'Rejected before the action' });
  });

  it('reaches the error handling of the application once', async () => {
    let handled = 0;
    if (driver === 'express') {
      @Middleware({ type: 'after' })
      class CountingErrorHandler implements ExpressErrorMiddlewareInterface {
        error(error: unknown, _request: unknown, _response: unknown, next: (error: unknown) => void): void {
          handled += 1;
          next(error);
        }
      }
      server = await listen(
        createExpressServer({ controllers: [defineController()], middlewares: [CountingErrorHandler] }),
      );
    } else {
      // With the default error handler off, the error goes on to the middlewares of the application.
      const app = new Koa();
      app.use(async (context, next) => {
        try {
          await next();
        } catch {
          handled += 1;
          context.status = 418;
        }
      });
      server = await listen(useKoaServer(app, { controllers: [defineController()], defaultErrorHandler: false }));
    }

    const response = await fetch(`${server.url}/rejected`);
    expect(response.status).toBe(driver === 'express' ? 400 : 418);
    expect(handled).toBe(1);
  });
});

describe.each(drivers)('a failing global middleware on %s', (driver, create) => {
  let server: Listening;

  afterEach(() => server.close());

  @JsonController('/guarded')
  class GuardedController {
    @Get('/')
    get(): string[] {
      return ['never'];
    }
  }

  it.each(['throws', 'rejects'] as const)(
    'that %s is answered once by the default error handler, with the status of its HttpError',
    async how => {
      server = await listen(
        create({ controllers: [GuardedController], middlewares: [failingGlobalMiddleware(driver, how)] }),
      );
      const response = await fetch(`${server.url}/guarded`);
      expect(response.status).toBe(401);
      // A global middleware runs before any action: its errors are JSON on a server whose actions are all JSON.
      expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('vary')).toBeNull();
      expect(await response.json()).toEqual(problem(401, 'UnauthorizedError', 'A token is required.'));
    },
  );

  it('reaches the error handling of the application once with the default error handler off', async () => {
    let handled = 0;
    const options = {
      controllers: [GuardedController],
      middlewares: [failingGlobalMiddleware(driver, 'rejects')],
      defaultErrorHandler: false,
    };
    if (driver === 'express') {
      const app = useExpressServer(express(), options);
      app.use(
        (
          error: unknown,
          _request: unknown,
          response: { status(code: number): { end(): void } },
          next: (error: unknown) => void,
        ) => {
          if (!(error instanceof UnauthorizedError)) {
            next(error);
            return;
          }
          handled += 1;
          response.status(418).end();
        },
      );
      server = await listen(app);
    } else {
      const app = new Koa();
      app.use(async (context, next) => {
        try {
          await next();
        } catch (error) {
          if (error instanceof UnauthorizedError) handled += 1;
          context.status = 418;
        }
      });
      server = await listen(useKoaServer(app, options));
    }
    expect((await fetch(`${server.url}/guarded`)).status).toBe(418);
    expect(handled).toBe(1);
  });

  it('leaves the failures of the steps after it to them', async () => {
    // A plain function middleware of the action fails with an error of the framework's own kind. Whoever answers it,
    // a global middleware that passed the request on must not answer it in their place.
    function teapot(): never {
      throw Object.assign(new Error('I am a teapot'), { status: 418, expose: true });
    }
    function defineController(): AnyClass {
      @JsonController('/teapot')
      class TeapotController {
        @Get('/')
        @UseBefore(teapot)
        get(): string {
          return 'never';
        }
      }
      return TeapotController;
    }
    const answer = async (middlewares: AnyClass[]): Promise<[number, string]> => {
      server = await listen(create({ controllers: [defineController()], middlewares }));
      const response = await fetch(`${server.url}/teapot`);
      const result: [number, string] = [response.status, await response.text()];
      await server.close();
      return result;
    };

    const withoutMiddleware = await answer([]);
    const withMiddleware = await answer([recordingMiddleware(driver, [], 'global', true)]);
    expect(withMiddleware).toEqual(withoutMiddleware);
    // Restarted, so that afterEach has a server to close.
    server = await listen(create({}));
  });
});

describe.each(drivers)('a request that two routes match on %s', (driver, create) => {
  const calls: string[] = [];

  function actionAfter(...args: unknown[]): unknown {
    calls.push('@UseAfter');
    const next = args[args.length - 1] as () => unknown;
    return next();
  }

  @JsonController('/users')
  class UserController {
    // The guide advises declaring the fixed route before the parameter route that also matches it.
    @Get('/me')
    @UseAfter(actionAfter)
    me(): unknown {
      calls.push('me');
      return { user: 'me' };
    }

    @Get('/:id')
    one(@Param('id') id: string): unknown {
      calls.push(`one ${id}`);
      return { user: id };
    }
  }

  const server = serve(() =>
    create({ controllers: [UserController], middlewares: [recordingAfterMiddleware(driver, calls)] }),
  );

  beforeEach(() => {
    calls.length = 0;
  });

  it('is answered by the first route, then runs the after middlewares of the request order', async () => {
    const response = await fetch(`${server.url}/users/me`);
    expect(await response.json()).toEqual({ user: 'me' });
    await callsReach(calls, 3);
    expect(calls).toEqual(['me', '@UseAfter', 'global after']);
  });

  it('runs the global after middlewares of a request that one route matches', async () => {
    const response = await fetch(`${server.url}/users/42`);
    expect(await response.json()).toEqual({ user: '42' });
    await callsReach(calls, 2);
    expect(calls).toEqual(['one 42', 'global after']);
  });
});

// Express has sent the answer when an @UseAfter middleware fails, while Koa sends nothing before its middlewares end.
// The guide lists this among the differences between the drivers.
describe.each([
  ['express', drivers[0][1], 200, { answered: true }, []],
  ['koa', drivers[1][1], 400, problem(400, 'BadRequestError', 'The after middleware failed.'), ['koa']],
] as const)(
  'an @UseAfter middleware that fails after the action on %s',
  (driver, create, status, body, formatterCalls) => {
    const formatted: string[] = [];

    function failingAfter(...args: unknown[]): never {
      void args;
      throw new BadRequestError('The after middleware failed.');
    }

    @JsonController('/late')
    class LateController {
      @Get('/')
      @UseAfter(failingAfter)
      get(): unknown {
        return { answered: true };
      }
    }

    const server = serve(() =>
      create({
        controllers: [LateController],
        errorFormatter: (_error, _action, response) => {
          formatted.push(driver);
          return response;
        },
      }),
    );

    it('keeps the answer on Express, where it is sent, and answers the error on Koa', async () => {
      const response = await fetch(`${server.url}/late`);
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual(body);
      expect(formatted).toEqual(formatterCalls);
    });
  },
);

describe.each(drivers)('query strings on %s', (_driver, create) => {
  let server: Listening;

  afterAll(() => server.close());

  it('keeps bracketed keys flat, as both drivers parse them by default', async () => {
    @JsonController('/query')
    class QueryController {
      @Get('/')
      get(@QueryParam('filter[keyword]', { required: false }) keyword: string): unknown {
        return { keyword: keyword ?? null };
      }
    }

    server = await listen(create({ controllers: [QueryController] }));
    const response = await fetch(`${server.url}/query?filter[keyword]=Um`);
    expect(await response.json()).toEqual({ keyword: 'Um' });
  });
});

describe('the cors option', () => {
  let server: Listening;

  afterEach(() => server.close());

  @JsonController('/cors')
  class CorsController {
    @Get('/')
    get(): unknown {
      return { ok: true };
    }
  }

  it.each([
    ['express', () => createExpressServer({ controllers: [CorsController], cors: cors() })],
    ['koa', () => createKoaServer({ controllers: [CorsController], cors: koaCors() })],
  ])('registers the CORS middleware it is given on %s', async (_driver, create) => {
    server = await listen(create());
    const response = await fetch(`${server.url}/cors`, { headers: { origin: 'http://example.test' } });
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');

    const preflight = await fetch(`${server.url}/cors`, {
      method: 'OPTIONS',
      headers: { origin: 'http://example.test', 'access-control-request-method': 'GET' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-methods')).toContain('GET');
  });
});

describe('the body parser on Koa', () => {
  let server: Listening;

  afterEach(() => server.close());

  it('parses only the bodies of the actions that read one', async () => {
    @JsonController('/parsed')
    class ParsedController {
      @Post('/')
      post(@Body() user: CreateUser): unknown {
        return user;
      }
    }

    const app = new Koa();
    useKoaServer(app, { controllers: [ParsedController] });
    app.use(context => {
      if (context.path === '/elsewhere') context.body = { parsed: context.request.body !== undefined };
    });
    server = await listen(app);

    expect(await (await postJson(`${server.url}/parsed`, '{"name":"Ada"}')).json()).toEqual({ name: 'Ada' });
    expect(await (await postJson(`${server.url}/elsewhere`, '{"name":"Ada"}')).json()).toEqual({ parsed: false });
  });
});

// The usual way of an Express middleware is to pass its error to next rather than throw it.
describe('an Express global middleware that passes an error to next', () => {
  @JsonController('/passed')
  class PassedController {
    @Get('/')
    get(): string[] {
      return ['never'];
    }
  }

  @Middleware({ type: 'before' })
  class PassingHttpError implements ExpressMiddlewareInterface {
    use(_request: unknown, _response: unknown, next: (error?: unknown) => void): void {
      next(new UnauthorizedError('A token is required.'));
    }
  }

  @Middleware({ type: 'before' })
  class PassingForeignError implements ExpressMiddlewareInterface {
    use(_request: unknown, _response: unknown, next: (error?: unknown) => void): void {
      next(Object.assign(new Error('The cache is down.'), { status: 503 }));
    }
  }

  // As express-jwt and passport do: a 4xx status, without expose.
  @Middleware({ type: 'before' })
  class PassingClientError implements ExpressMiddlewareInterface {
    use(_request: unknown, _response: unknown, next: (error?: unknown) => void): void {
      next(Object.assign(new Error('jwt expired at 2026-12-16T09:00:00Z'), { name: 'UnauthorizedError', status: 401 }));
    }
  }

  let server: Listening;

  afterEach(() => server.close());

  it('has an HttpError answered once, with its status, as one that it throws', async () => {
    server = await listen(createExpressServer({ controllers: [PassedController], middlewares: [PassingHttpError] }));
    const response = await fetch(`${server.url}/passed`);
    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.json()).toEqual(problem(401, 'UnauthorizedError', 'A token is required.'));
  });

  it('has a client error answered with its status, and a message that does not quote it', async () => {
    let handled = 0;
    const app = useExpressServer(express(), { controllers: [PassedController], middlewares: [PassingClientError] });
    app.use((error: unknown, _request: unknown, _response: unknown, next: (error: unknown) => void) => {
      handled += 1;
      next(error);
    });
    server = await listen(app);
    const response = await fetch(`${server.url}/passed`);
    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
    expect(await response.json()).toEqual(problem(401, 'UnauthorizedError'));
    expect(handled).toBe(0);
  });

  it('leaves another error to the error middlewares of the application, as it is', async () => {
    let handled = 0;
    const app = useExpressServer(express(), { controllers: [PassedController], middlewares: [PassingForeignError] });
    app.use(
      (
        error: { status?: unknown },
        _request: unknown,
        response: { status(code: number): { end(): void } },
        next: (error: unknown) => void,
      ) => {
        if (error.status !== 503) {
          next(error);
          return;
        }
        handled += 1;
        response.status(503).end();
      },
    );
    server = await listen(app);
    expect((await fetch(`${server.url}/passed`)).status).toBe(503);
    expect(handled).toBe(1);
  });
});

// The error of context.throw() with a 4xx status says that its message is for the client: it is answered with its
// status and message, as Koa's own handler did.
describe('a Koa global middleware that calls context.throw()', () => {
  @JsonController('/thrown')
  class ThrownController {
    @Get('/')
    get(): string[] {
      return ['never'];
    }
  }

  @Middleware({ type: 'before' })
  class ThrowingKoaMiddleware implements KoaMiddlewareInterface {
    use(context: Context): never {
      context.throw(401, 'A token is required.');
    }
  }

  const server = serve(() =>
    createKoaServer({ controllers: [ThrownController], middlewares: [ThrowingKoaMiddleware] }),
  );

  it('is answered with its status and message', async () => {
    const response = await fetch(`${server.url}/thrown`);
    expect(response.status).toBe(401);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.json()).toEqual(problem(401, 'UnauthorizedError', 'A token is required.'));
  });
});

describe('a Koa global middleware before a step of the application that fails', () => {
  it('has the error that it makes of the failure answered as its own', async () => {
    @Middleware({ type: 'before' })
    class TranslatingMiddleware implements KoaMiddlewareInterface {
      async use(_context: Context, next: Next): Promise<void> {
        await next().catch(() => {
          throw new BadRequestError('The order is closed.');
        });
      }
    }
    const app = useKoaServer(new Koa(), { controllers: [], middlewares: [TranslatingMiddleware] });
    app.use(() => {
      throw new Error('A step of the application failed.');
    });
    const server = await listen(app);
    try {
      const response = await fetch(`${server.url}/no-action-here`, { headers: { accept: 'application/json' } });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(problem(400, 'BadRequestError', 'The order is closed.'));
    } finally {
      await server.close();
    }
  });

  it('passes the failure on as it is, to the error handling of the application', async () => {
    const failure = new Error('A step of the application failed.');
    const caught: unknown[] = [];
    const app = new Koa();
    app.use(async (context, next) => {
      try {
        await next();
      } catch (error) {
        caught.push(error);
        context.status = 418;
      }
    });
    useKoaServer(app, { middlewares: [recordingMiddleware('koa', [], 'global', true)] });
    app.use(() => {
      throw failure;
    });
    const server = await listen(app);
    try {
      expect((await fetch(`${server.url}/no-action-here`)).status).toBe(418);
      expect(caught).toEqual([failure]);
    } finally {
      await server.close();
    }
  });
});

// The steps of a Koa route run as one middleware, which keeps the rule of koa-compose: a step calls next once.
describe('a middleware of an action that calls next twice on Koa', () => {
  let runs = 0;
  const failures: unknown[] = [];

  function twice(_context: Context, next: Next): Promise<unknown> {
    void next();
    return next();
  }

  @JsonController('/twice')
  class TwiceController {
    @Get('/')
    @UseBefore(twice)
    get(): unknown {
      runs += 1;
      return { runs };
    }
  }

  const server = serve(() => {
    const app = createKoaServer({ controllers: [TwiceController] });
    app.on('error', (error: unknown) => failures.push(error));
    return app;
  });

  it('runs the action once, and fails the second call', async () => {
    const response = await fetch(`${server.url}/twice`);
    expect(response.status).toBe(500);
    await new Promise(resolve => setImmediate(resolve));
    expect(runs).toBe(1);
    expect(failures).toEqual([new Error('next() called multiple times')]);
  });
});

describe('the query parser on Express', () => {
  let server: Listening;

  afterEach(() => server.close());

  it('takes the extended parser the application sets', async () => {
    class Filter {
      @IsString()
      keyword: string;
    }

    @JsonController('/extended')
    class ExtendedController {
      @Get('/')
      get(@QueryParam('filter') filter: Filter): unknown {
        return { filter };
      }
    }

    const app = express();
    app.set('query parser', 'extended');
    server = await listen(useExpressServer(app, { controllers: [ExtendedController] }));
    const response = await fetch(`${server.url}/extended?filter[keyword]=Um`);
    expect(await response.json()).toEqual({ filter: { keyword: 'Um' } });
  });
});
