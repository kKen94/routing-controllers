import { once } from 'node:events';
import { Duplex, Readable, Stream } from 'node:stream';
import express from 'express';
import type { NextFunction, Request, Response as ExpressResponse } from 'express';
import type { Context, Next } from 'koa';
import { Controller } from '../../src/decorators/controller.decorator';
import { Ctx } from '../../src/decorators/ctx.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Res } from '../../src/decorators/res.decorator';
import { UseAfter } from '../../src/decorators/use-after.decorator';
import { BadRequestError } from '../../src/http-error/bad-request-error';
import { InternalServerError } from '../../src/http-error/internal-server-error';
import type { Action, LateErrorHandler } from '../../src/index';
import { createExpressServer, useExpressServer } from '../../src/express';
import { createKoaServer } from '../../src/koa';
import { drivers } from '../utilities/drivers';
import { Listening, listen } from '../utilities/listen';
import { later, laterRejected } from '../utilities/requests';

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
 * The values of an action that gives two of them, then fails.
 */
async function* failingValues(failure: unknown): AsyncGenerator<unknown> {
  yield { id: 1 };
  yield await later({ id: 2 });
  await laterRejected(failure);
}

/**
 * The failures of an async iterable after its first value, and what is reported for each: one without a reason is an
 * InternalServerError, as for an action.
 */
const valueFailures: [kind: string, failure: unknown, reported: Error][] = [
  ['an error', new Error('the cursor failed'), new Error('the cursor failed')],
  ['a failure without a reason', undefined, new InternalServerError('Internal Server Error')],
];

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

  it.each(valueFailures)(
    'gives %s of an async iterable after its first value to onLateError, and closes the response',
    async (_kind, failure, reported) => {
      @JsonController('/values')
      class ValueController {
        @Get('/')
        values(): AsyncIterable<unknown> {
          return failingValues(failure);
        }
      }
      const late: unknown[] = [];
      const errorFormatter = jest.fn();
      server = await listen(
        createExpressServer({
          controllers: [ValueController],
          onLateError: error => late.push(error),
          errorFormatter,
        }),
      );

      const response = await fetch(`${server.url}/values`);
      expect(response.status).toBe(200);
      await expect(response.text()).rejects.toThrow('terminated');
      await lateErrorsReach(late, 1);

      expect(late).toEqual([reported]);
      expect(errorFormatter).not.toHaveBeenCalled();
    },
  );

  it('takes a stream of the legacy API that closes without its end for one that failed', async () => {
    @Controller('/closing-legacy')
    class ClosingLegacyController {
      @Get('/')
      get(): Stream {
        const source = new Stream();
        setImmediate(() => source.emit('close'));
        return source;
      }
    }
    server = await listen(createExpressServer({ controllers: [ClosingLegacyController] }));
    const response = await fetch(`${server.url}/closing-legacy`);
    expect([response.status, await response.text()]).toEqual([500, 'Internal Server Error']);
  });

  it('takes a stream that closes right after its last byte for a whole one', async () => {
    @Controller('/closing-after')
    class ClosingAfterController {
      // Its `end` never comes.
      @Get('/')
      get(): Readable {
        const chunks = ['who', 'le', null];
        return new Readable({
          read() {
            this.push(chunks.shift());
            if (chunks.length === 0) this.destroy();
          },
        });
      }
    }
    const late: unknown[] = [];
    server = await listen(
      createExpressServer({ controllers: [ClosingAfterController], onLateError: error => late.push(error) }),
    );
    const response = await fetch(`${server.url}/closing-after`);
    expect([response.status, await response.text()]).toEqual([200, 'whole']);
    expect(late).toEqual([]);
  });

  it('takes a two-way stream that closes after its last byte for a whole one, though nobody ended its other side', async () => {
    const source = new Duplex({
      read() {
        this.push('the whole text');
        this.push(null);
      },
    });
    source.once('end', () => source.destroy());
    const closed = once(source, 'close');
    @Controller('/two-way')
    class TwoWayController {
      @Get('/')
      get(): Duplex {
        return source;
      }
    }
    const late: unknown[] = [];
    server = await listen(
      createExpressServer({ controllers: [TwoWayController], onLateError: error => late.push(error) }),
    );
    const response = await fetch(`${server.url}/two-way`);
    expect([response.status, await response.text()]).toEqual([200, 'the whole text']);
    await closed;
    expect(late).toEqual([]);
  });

  it('reports nothing for an action that answers by itself, whose response is left as it is', async () => {
    @JsonController('/own')
    class AnsweringController {
      // It returns the response, which it sends on a later turn, as a proxy does.
      @Get('/returned')
      returned(@Res() response: ExpressResponse): ExpressResponse {
        setImmediate(() => response.end('by the action'));
        return response;
      }

      @Get('/sent')
      sent(@Res() response: ExpressResponse): void {
        response.end('by the action');
      }

      @Get('/sent/value')
      sentValue(@Res() response: ExpressResponse): string {
        response.end('by the action');
        return 'ignored';
      }
    }
    const late: unknown[] = [];
    server = await listen(
      createExpressServer({ controllers: [AnsweringController], onLateError: error => late.push(error) }),
    );
    for (const path of ['returned', 'sent', 'sent/value']) {
      const response = await fetch(`${server.url}/own/${path}`);
      expect([response.status, await response.text()]).toEqual([200, 'by the action']);
      expect(response.headers.get('content-type')).toBeNull();
    }
    await new Promise(resolve => setImmediate(resolve));
    expect(late).toEqual([]);
  });

  it('sends nothing more of a stream that goes on after its error', async () => {
    @Controller('/going-on')
    class GoingOnController {
      // It emits the error by hand, as older libraries do, which leaves it open.
      @Get('/')
      get(): Readable {
        const source = new Readable({ read: () => undefined });
        setImmediate(() => {
          source.emit('error', new Error('the source failed'));
          source.push('more data');
        });
        return source;
      }
    }
    server = await listen(createExpressServer({ controllers: [GoingOnController] }));
    const response = await fetch(`${server.url}/going-on`);
    expect([response.status, await response.text()]).toEqual([500, 'Internal Server Error']);
    expect((await fetch(`${server.url}/going-on`)).status).toBe(500);
  });

  it('receives the failure of a stream that closes because its client left', async () => {
    const failure = new Error('the file was not released');
    @Controller('/unreleased')
    class UnreleasedController {
      @Get('/')
      get(): Readable {
        return new Readable({
          read() {
            this.push('data');
          },
          destroy(_error, callback) {
            callback(failure);
          },
        });
      }
    }
    const late: unknown[] = [];
    server = await listen(
      createExpressServer({ controllers: [UnreleasedController], onLateError: error => late.push(error) }),
    );
    const client = new AbortController();
    const response = await fetch(`${server.url}/unreleased`, { signal: client.signal });
    client.abort();
    await expect(response.text()).rejects.toThrow('aborted');
    await lateErrorsReach(late, 1);
    expect(late).toEqual([failure]);
  });

  it('takes a stream that closes before its end for one that failed', async () => {
    let source = failingStream().source;
    @Controller('/closing')
    class ClosingController {
      @Get('/')
      get(): Readable {
        return source;
      }
    }
    const late: unknown[] = [];
    server = await listen(
      createExpressServer({ controllers: [ClosingController], onLateError: error => late.push(error) }),
    );

    // Closed without an error, before the action returns it.
    source.destroy();
    const unsent = await fetch(`${server.url}/closing`);
    expect([unsent.status, await unsent.text()]).toEqual([500, 'Internal Server Error']);
    expect(late).toEqual([]);

    source = failingStream().source;
    const response = await fetch(`${server.url}/closing`);
    source.destroy();
    await expect(response.text()).rejects.toThrow('terminated');
    expect(late).toEqual([expect.objectContaining({ code: 'ERR_STREAM_PREMATURE_CLOSE' })]);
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
      this.answerLater(context);
      return context;
    }

    @Get('/later/nothing')
    laterNothing(@Ctx() context: Context): void {
      this.answerLater(context);
    }

    @Get('/later/failed')
    laterFailed(@Ctx() context: Context): void {
      this.answerLater(context);
      throw new BadRequestError('The action failed.');
    }

    private answerLater(context: Context): void {
      context.respond = false;
      setImmediate(() => context.res.writeHead(200, { 'Content-Type': 'text/plain' }).end('answered later'));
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

  it('gives the failure of an action that answers later by itself to onLateError', async () => {
    const late: unknown[] = [];
    server = await listen(createKoaServer({ controllers: [LateController], onLateError: error => late.push(error) }));

    const response = await fetch(`${server.url}/late/later/failed`);
    expect([response.status, await response.text()]).toEqual([200, 'answered later']);
    await lateErrorsReach(late, 1);

    expect(late).toEqual([new BadRequestError('The action failed.')]);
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
      ['/late/later/nothing', 200, 'answered later'],
      ['/raw/later', 200, 'answered later'],
      ['/raw/missing', 404, 'missing here'],
    ] as const) {
      const response = await fetch(`${server.url}${path}`);
      expect([response.status, await response.text()]).toEqual([status, text]);
    }
    await new Promise(resolve => setImmediate(resolve));

    expect(late).toEqual([]);
  });

  it.each(valueFailures)(
    'leaves %s of an async iterable after its first value to the application, as that of any stream',
    async (_kind, failure, reported) => {
      @JsonController('/values')
      class ValueController {
        @Get('/')
        values(): AsyncIterable<unknown> {
          return failingValues(failure);
        }
      }
      const late: unknown[] = [];
      const emitted: unknown[] = [];
      const app = createKoaServer({ controllers: [ValueController], onLateError: error => late.push(error) });
      app.on('error', (error: unknown) => emitted.push(error));
      server = await listen(app);

      const response = await fetch(`${server.url}/values`);
      expect(response.status).toBe(200);
      await expect(response.text()).rejects.toThrow('terminated');
      await lateErrorsReach(emitted, 2);

      // Koa emits the error of a stream twice: when the stream fails, and when its response ends.
      expect(emitted).toEqual([reported, reported]);
      expect(late).toEqual([]);
    },
  );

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

  it('receives the failure of the clean-up of an async iterable without the default error handler too', async () => {
    const failure = new Error('the connection was not released');
    @JsonController('/values')
    class ValueController {
      @Get('/')
      values(): AsyncIterable<unknown> {
        const next = (): Promise<IteratorResult<unknown>> => later({ done: false, value: 1 });
        return { [Symbol.asyncIterator]: () => ({ next, return: () => laterRejected(failure) }) };
      }
    }
    const late: unknown[] = [];
    const server = await listen(
      create({ controllers: [ValueController], defaultErrorHandler: false, onLateError: error => late.push(error) }),
    );
    try {
      expect((await fetch(`${server.url}/values`, { method: 'HEAD' })).status).toBe(200);
      await lateErrorsReach(late, 1);
      expect(late).toEqual([failure]);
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
