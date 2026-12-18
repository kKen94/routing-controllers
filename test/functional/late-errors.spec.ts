import { Readable } from 'node:stream';
import express from 'express';
import type { NextFunction, Request, Response as ExpressResponse } from 'express';
import type { Context, Next } from 'koa';
import { Controller } from '../../src/decorators/controller.decorator';
import { Ctx } from '../../src/decorators/ctx.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { UseAfter } from '../../src/decorators/use-after.decorator';
import { BadRequestError } from '../../src/http-error/bad-request-error';
import type { Action, LateErrorHandler } from '../../src/index';
import { createExpressServer, useExpressServer } from '../../src/express';
import { createKoaServer } from '../../src/koa';
import { drivers } from '../utilities/drivers';
import { Listening, listen } from '../utilities/listen';

// The errors that come once a response is under way, after its headers were sent, can no longer change it: the default
// error handler gives them to the onLateError option, the place to log them, and closes a response that Express cut
// short. They never reach the errorFormatter.

/**
 * A stream that sends a first part, then fails when the test says so, once the client has the headers.
 */
function failingStream(): { source: Readable; fail: () => void } {
  const source = new Readable({
    read() {
      // The test pushes the data and fails the source itself.
    },
  });
  source.push('the first part');
  return { source, fail: () => source.destroy(new Error('the source failed')) };
}

/**
 * Waits for the late errors that a handler records.
 */
async function lateErrorsReach(errors: unknown[], count: number): Promise<void> {
  for (let attempt = 0; attempt < 100 && errors.length < count; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

describe('late errors on Express', () => {
  let server: Listening | undefined;
  let fail: (() => void) | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  @Controller('/late')
  class LateController {
    @Get('/stream')
    stream(): Readable {
      const stream = failingStream();
      fail = stream.fail;
      return stream.source;
    }

    @Get('/after')
    @UseAfter(() => {
      throw new BadRequestError('The after middleware failed.');
    })
    after(): string {
      return 'answered';
    }

    @Get('/ok')
    ok(): string {
      return 'ok';
    }
  }

  it('gives the failure of a stream after its first byte to onLateError, and closes the response', async () => {
    const late: [unknown, Action][] = [];
    const errorFormatter = jest.fn();
    server = await listen(
      createExpressServer({
        controllers: [LateController],
        onLateError: (error, action) => late.push([error, action]),
        errorFormatter,
      }),
    );

    const response = await fetch(`${server.url}/late/stream`);
    expect(response.status).toBe(200);
    defined(fail)();
    await expect(response.text()).rejects.toThrow('terminated');
    await lateErrorsReach(late, 1);

    expect(late).toHaveLength(1);
    expect(late[0]?.[0]).toEqual(new Error('the source failed'));
    expect((late[0]?.[1].request as Request).path).toBe('/late/stream');
    expect(errorFormatter).not.toHaveBeenCalled();
    expect((await fetch(`${server.url}/late/ok`)).status).toBe(200);
  });

  it('gives the failure of an @UseAfter middleware after the answer to onLateError', async () => {
    const late: unknown[] = [];
    server = await listen(
      createExpressServer({ controllers: [LateController], onLateError: error => late.push(error) }),
    );

    const response = await fetch(`${server.url}/late/after`);
    expect([response.status, await response.text()]).toEqual([200, 'answered']);
    await lateErrorsReach(late, 1);

    expect(late).toEqual([new BadRequestError('The after middleware failed.')]);
  });

  it('survives an onLateError that throws or rejects', async () => {
    // The types refuse a handler that returns a promise, but JavaScript and casts can pass one, such as one that awaits
    // a logger. Jest fails the test if the rejection goes unhandled, as Node.js would stop the process.
    const handlers: unknown[] = [
      () => {
        throw new Error('the logger failed');
      },
      () => Promise.reject(new Error('the log shipper is down')),
    ];
    for (const onLateError of handlers) {
      server = await listen(
        createExpressServer({ controllers: [LateController], onLateError: onLateError as LateErrorHandler }),
      );
      const response = await fetch(`${server.url}/late/after`);
      expect([response.status, await response.text()]).toEqual([200, 'answered']);
      await new Promise(resolve => setImmediate(resolve));
      expect((await fetch(`${server.url}/late/ok`)).status).toBe(200);
      await server.close();
      server = undefined;
    }
  });

  it('passes the failure of a stream after its first byte to the application without the default error handler', async () => {
    const seen: unknown[] = [];
    const app = useExpressServer(express(), { controllers: [LateController], defaultErrorHandler: false });
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Express recognizes an error handler by its four parameters.
    app.use((error: unknown, _request: Request, response: ExpressResponse, _next: NextFunction) => {
      seen.push(error);
      response.destroy();
    });
    server = await listen(app);

    const response = await fetch(`${server.url}/late/stream`);
    defined(fail)();
    await expect(response.text()).rejects.toThrow('terminated');
    await lateErrorsReach(seen, 1);

    expect(seen).toEqual([new Error('the source failed')]);
  });
});

describe('late errors on Koa', () => {
  let server: Listening | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  @JsonController('/late')
  class LateController {
    // The action answers on the Node.js response itself, and tells Koa to leave it alone.
    @Get('/own')
    @UseAfter(() => {
      throw new BadRequestError('The after middleware failed.');
    })
    own(@Ctx() context: Context): Context {
      context.respond = false;
      context.res.statusCode = 200;
      context.res.end('answered');
      return context;
    }

    @Get('/after')
    @UseAfter(() => {
      throw new BadRequestError('The after middleware failed.');
    })
    after(): unknown {
      return { answered: true };
    }

    // The action answers on the Node.js response itself, on a later turn, as a proxy does.
    @Get('/later')
    later(@Ctx() context: Context): Context {
      context.respond = false;
      setImmediate(() => context.res.writeHead(200, { 'Content-Type': 'text/plain' }).end('answered later'));
      return context;
    }
  }

  it('gives the failure of a step after an answer of the action to onLateError', async () => {
    const late: unknown[] = [];
    const errorFormatter = jest.fn();
    server = await listen(
      createKoaServer({ controllers: [LateController], onLateError: error => late.push(error), errorFormatter }),
    );

    const response = await fetch(`${server.url}/late/own`);
    expect([response.status, await response.text()]).toEqual([200, 'answered']);
    await lateErrorsReach(late, 1);

    expect(late).toEqual([new BadRequestError('The after middleware failed.')]);
    expect(errorFormatter).not.toHaveBeenCalled();
  });

  it('reports nothing for the responses that the action or a step after the routes write later themselves', async () => {
    const late: unknown[] = [];
    const app = createKoaServer({ controllers: [LateController], onLateError: error => late.push(error) });
    // A step of the application after the routes, as a proxy: it answers on the Node.js response, on a later turn.
    app.use((context: Context, next: Next) => {
      if (context.path === '/raw/later') {
        context.respond = false;
        setImmediate(() => context.res.writeHead(200, { 'Content-Type': 'text/plain' }).end('answered later'));
        return Promise.resolve();
      }
      if (context.path === '/raw/missing') {
        context.res.writeHead(404, { 'Content-Type': 'text/plain' }).end('missing here');
        return Promise.resolve();
      }
      return next();
    });
    server = await listen(app);

    for (const [path, status, text] of [
      ['/late/later', 200, 'answered later'],
      ['/raw/later', 200, 'answered later'],
      ['/raw/missing', 404, 'missing here'],
    ] as const) {
      const response = await fetch(`${server.url}${path}`);
      expect([response.status, await response.text()]).toEqual([status, text]);
    }
    await new Promise(resolve => setImmediate(resolve));

    expect(late).toEqual([]);
  });

  it('answers the failure of an @UseAfter middleware, which comes before Koa sends anything', async () => {
    const late: unknown[] = [];
    server = await listen(createKoaServer({ controllers: [LateController], onLateError: error => late.push(error) }));

    const response = await fetch(`${server.url}/late/after`);
    expect(response.status).toBe(400);
    expect(late).toEqual([]);
  });
});

describe.each(drivers)('the onLateError option on %s', (_driver, create) => {
  @JsonController('/plain')
  class PlainController {
    @Get('/')
    get(): never {
      throw new BadRequestError('An error before the answer.');
    }
  }

  it('is not called for an error that the response carries', async () => {
    const onLateError = jest.fn();
    const server = await listen(create({ controllers: [PlainController], onLateError }));
    try {
      expect((await fetch(`${server.url}/plain`)).status).toBe(400);
      expect(onLateError).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });

  it('stops the server at startup when it is not a function', () => {
    expect(() => create({ controllers: [PlainController], onLateError: 'log' as unknown as LateErrorHandler })).toThrow(
      new TypeError('The onLateError option must be a function.'),
    );
  });
});

function defined<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('The action has not run.');
  return value;
}
