import { EventEmitter, on, once } from 'node:events';
import type { ServerResponse } from 'node:http';
import { connect, constants, createServer } from 'node:http2';
import type { ClientHttp2Session, Http2Server } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import Koa from 'koa';
import type { Context } from 'koa';
import { ContentType } from '../../src/decorators/content-type.decorator';
import { createParamDecorator } from '../../src/decorators/create-param-decorator.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Header } from '../../src/decorators/header.decorator';
import { HttpCode } from '../../src/decorators/http-code.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { NotFoundError } from '../../src/http-error/not-found-error';
import type { Action } from '../../src/index';
import { createKoaServer, useKoaServer } from '../../src/koa';
import { drivers } from '../utilities/drivers';
import { ForeignReadable } from '../utilities/foreign-readable';
import { serve } from '../utilities/listen';
import type { Listenable } from '../utilities/listen';
import { problem, PROBLEM_JSON, SERVER_ERROR } from '../utilities/problems';
import { later, laterRejected } from '../utilities/requests';

// When the values of an async iterable and the bytes of a stream start to go out, how a slow client holds them back,
// and what ends them: an error, a client that leaves, or a response without a body.

/** The response of Node.js, which both frameworks wrap. */
const NodeResponse = createParamDecorator({
  value: (action: Action) => (action.context === undefined ? action.response : (action.context as Context).res),
});

/**
 * An async iterable that records what is asked of its iterator. It gives the values that it has, then waits for others.
 */
class Source implements AsyncIterable<unknown> {
  /** What was asked of the iterator, in order. */
  readonly calls: ('next' | 'return')[] = [];

  /** Settles when the iterator is told to end. */
  readonly closed: Promise<void>;

  private readonly close: () => void;
  private readonly values: unknown[];
  private waiting: ((value: unknown) => void) | undefined;

  constructor(...values: unknown[]) {
    ({ promise: this.closed, resolve: this.close } = Promise.withResolvers<void>());
    this.values = values;
  }

  /** Gives a value to the iterator that waits for one. */
  give(value: unknown): void {
    this.waiting?.(value);
  }

  [Symbol.asyncIterator](): AsyncIterator<unknown> {
    return {
      next: async () => {
        this.calls.push('next');
        if (this.values.length > 0) return { done: false, value: this.values.shift() };
        return { done: false, value: await new Promise(resolve => (this.waiting = resolve)) };
      },
      return: () => {
        this.calls.push('return');
        this.close();
        return Promise.resolve({ done: true, value: undefined });
      },
    };
  }
}

/** A generator that gives some values, then fails. */
async function* failingAfter(values: unknown[], failure: unknown): AsyncGenerator<unknown> {
  for (const value of values) yield await later(value);
  await laterRejected(failure);
}

/** A generator that gives values without end, and tells when its clean-up runs, which can fail. */
async function* endless(cleaned: () => void): AsyncGenerator<unknown> {
  try {
    for (let value = 0; ; value += 1) yield await later(value);
  } finally {
    cleaned();
  }
}

/** A stream that gives some chunks, then stays silent, and what settles once it is destroyed or cancelled. */
interface SilentStream {
  stream: unknown;
  closed: Promise<string>;
}

function silentStream(objectMode: boolean, ...chunks: unknown[]): SilentStream {
  const stream = new Readable({
    objectMode,
    read() {
      if (chunks.length > 0) this.push(chunks.shift());
    },
  });
  return { stream, closed: once(stream, 'close').then(() => 'closed') };
}

function silentWebStream(...chunks: unknown[]): SilentStream {
  const { promise: closed, resolve } = Promise.withResolvers<string>();
  const stream = new ReadableStream<unknown>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
    },
    cancel: () => resolve('closed'),
  });
  return { stream, closed };
}

/** Lets what is ready run, such as what follows the end of a response. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await later(undefined);
}

describe.each(drivers)('the life of a stream on %s', (_driver, create) => {
  /** What the actions return, which each test gives. */
  let result: () => unknown;
  /** Settles when an action was called. */
  let called: PromiseWithResolvers<void>;
  /** Settles when the response of the last action is over, sent or not. */
  let over: Promise<unknown>;
  /** What the onLateError option received. */
  const lateErrors: unknown[] = [];

  @JsonController('/given')
  class GivenController {
    @Get('/')
    json(@NodeResponse response: ServerResponse): unknown {
      over = once(response, 'close');
      called.resolve();
      return result();
    }

    @Get('/csv')
    @ContentType('text/csv')
    @Header('Cache-Control', 'public')
    csv(@NodeResponse response: ServerResponse): unknown {
      return this.json(response);
    }

    @Get('/204')
    @HttpCode(204)
    noContent(@NodeResponse response: ServerResponse): unknown {
      return this.json(response);
    }

    @Get('/205')
    @HttpCode(205)
    resetContent(@NodeResponse response: ServerResponse): unknown {
      return this.json(response);
    }

    @Get('/304')
    @HttpCode(304)
    notModified(@NodeResponse response: ServerResponse): unknown {
      return this.json(response);
    }

    // Returns only once the client left.
    @Get('/too-late')
    async tooLate(@NodeResponse response: ServerResponse): Promise<unknown> {
      over = once(response, 'close');
      called.resolve();
      await over;
      return result();
    }
  }

  const server = serve(() => {
    const app: Listenable = create({ controllers: [GivenController], onLateError: error => lateErrors.push(error) });
    // Koa reports each client that leaves a stream on the application, and prints it when nothing listens.
    if (app instanceof Koa) app.silent = true;
    return app;
  });

  beforeEach(() => {
    called = Promise.withResolvers();
    lateErrors.length = 0;
  });

  /** Asks for a path, and tells how to leave. */
  function visit(path: string): { response: Promise<Response>; leave: () => Promise<void> } {
    const client = new AbortController();
    const response = fetch(`${server.url}${path}`, { signal: client.signal });
    const leave = async (): Promise<void> => {
      client.abort();
      await expect(response.then(answer => answer.text())).rejects.toThrow('aborted');
      await over;
    };
    return { response, leave };
  }

  describe('the start', () => {
    it('waits for the first value, which sends the status and the headers', async () => {
      const source = new Source();
      result = () => source;
      let isAnswered = false;
      const { response, leave } = visit('/given');
      void response.then(() => (isAnswered = true));
      await called.promise;
      await settle();
      expect([source.calls, isAnswered]).toEqual([['next'], false]);

      source.give(1);
      expect((await response).status).toBe(200);
      await leave();
    });

    it('answers an error before the first value as any error of the action', async () => {
      result = () => failingAfter([], new NotFoundError('No such report.'));
      const response = await fetch(`${server.url}/given/csv`);
      expect([response.status, response.headers.get('content-type')]).toEqual([404, PROBLEM_JSON]);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual(problem(404, 'NotFoundError', 'No such report.'));
    });

    it('answers a failure without a reason before the first value with a 500', async () => {
      result = () => failingAfter([], undefined);
      const response = await fetch(`${server.url}/given`);
      expect([response.status, await response.json()]).toEqual([500, SERVER_ERROR]);
    });

    it('answers a first value that the format cannot write as an error, and ends the values', async () => {
      const source = new Source({ no: 'text' });
      result = () => source;
      const response = await fetch(`${server.url}/given/csv`);
      expect([response.status, await response.json()]).toEqual([500, SERVER_ERROR]);
      await source.closed;
      expect(source.calls).toEqual(['next', 'return']);
    });

    it('takes an iterator that failed for ended, as the language does', async () => {
      const end = jest.fn();
      result = () => ({
        [Symbol.asyncIterator]: () => ({ next: () => laterRejected(new NotFoundError()), return: end }),
      });
      expect((await fetch(`${server.url}/given`)).status).toBe(404);
      expect(end).not.toHaveBeenCalled();
    });

    it('answers an iterable whose iterator does not follow its contract with a 500', async () => {
      for (const iterator of [undefined, {}, { next: () => undefined }]) {
        result = () => ({ [Symbol.asyncIterator]: () => iterator });
        const response = await fetch(`${server.url}/given`);
        expect([response.status, await response.json()]).toEqual([500, SERVER_ERROR]);
      }
    });
  });

  describe('a slow client', () => {
    it('holds back the values that it does not read, though they are ready', async () => {
      const total = 1000;
      let given = 0;
      const { promise: cleaned, resolve } = Promise.withResolvers<void>();
      result = async function* () {
        try {
          for (; given < total; given += 1) yield await Promise.resolve('x'.repeat(100_000));
        } finally {
          resolve();
        }
      };
      // The client reads the headers and no more.
      const { response, leave } = visit('/given');
      await response;
      await settle();
      await leave();
      await cleaned;
      expect(given).toBeGreaterThan(0);
      expect(given).toBeLessThan(total / 2);
    });

    it('holds back a stream of another library', async () => {
      const source = new ForeignReadable(Array.from({ length: 1000 }, () => 'x'.repeat(100_000)));
      result = () => source;
      const { response, leave } = visit('/given');
      await response;
      await settle();
      await leave();
      expect(source.left).toBeGreaterThan(500);
    });
  });

  describe('a client that leaves', () => {
    it.each([
      ['while the next one is read', '/given', [1, 2], ['next', 'next', 'next', 'return']],
      ['before the first one', '/given', [], ['next', 'return']],
      ['without reading any, when the action returns them too late', '/given/too-late', [1, 2], ['return']],
    ])('ends the values once, %s', async (_when, path, values, calls) => {
      const source = new Source(...values);
      result = () => source;
      const { response, leave } = visit(path);
      await (path === '/given' && values.length > 0 ? response : called.promise);
      await settle();
      await leave();
      await source.closed;
      await settle();
      expect(source.calls).toEqual(calls);
    });

    it('runs the clean-up of a generator', async () => {
      const cleaned = jest.fn();
      result = () => endless(cleaned);
      const { response, leave } = visit('/given');
      await response;
      await leave();
      await settle();
      expect(cleaned).toHaveBeenCalledTimes(1);
      expect(lateErrors).toEqual([]);
    });

    it('stops an iterator that has no return()', async () => {
      const next = jest.fn(() => later({ done: false, value: 1 }));
      result = () => ({ [Symbol.asyncIterator]: () => ({ next }) });
      const { response, leave } = visit('/given');
      await response;
      await leave();
      await settle();
      const calls = next.mock.calls.length;
      await settle();
      expect(next).toHaveBeenCalledTimes(calls);
      expect(lateErrors).toEqual([]);
    });

    describe.each([
      ['a Node.js stream in object mode', (...chunks: unknown[]) => silentStream(true, ...chunks)],
      ['a web stream', silentWebStream],
    ])('closes %s', (_kind, open) => {
      it.each([
        ['after a value', '/given', [{ id: 1 }]],
        ['after bytes, which go out as they are', '/given', [Buffer.from('bytes')]],
        ['before its first value', '/given', []],
        ['that the action returns too late', '/given/too-late', [{ id: 1 }]],
      ])('that is silent %s', async (_when, path, chunks) => {
        const { stream, closed } = open(...chunks);
        result = () => stream;
        const { response, leave } = visit(path);
        await (path === '/given' && chunks.length > 0 ? response : called.promise);
        await settle();
        await leave();
        expect(await closed).toBe('closed');
        expect(lateErrors).toEqual([]);
      });
    });

    it('closes a stream of bytes that the action returns too late', async () => {
      const { stream, closed } = silentStream(false, 'bytes');
      result = () => stream;
      const { leave } = visit('/given/too-late');
      await called.promise;
      await leave();
      expect(await closed).toBe('closed');
    });

    /** Reads the events of an emitter until the client leaves, as a generator has to be told. */
    async function* pricesOf(emitter: EventEmitter): AsyncGenerator<unknown> {
      const left = new AbortController();
      void over.then(() => {
        left.abort();
      });
      for await (const [price] of on(emitter, 'price', { signal: left.signal })) yield price as unknown;
    }

    it.each([
      ['that are the result', (emitter: EventEmitter) => on(emitter, 'price')],
      ['that a generator reads with a signal', pricesOf],
    ])('ends the events of an emitter %s, before the first one and after it', async (_kind, open) => {
      const emitter = new EventEmitter();
      result = () => open(emitter);
      for (const isStarted of [false, true]) {
        called = Promise.withResolvers();
        const { response, leave } = visit('/given');
        await called.promise;
        await settle();
        expect(emitter.listenerCount('price')).toBe(1);
        if (isStarted) {
          emitter.emit('price', 1);
          await response;
        }
        await leave();
        await settle();
        expect(emitter.listenerCount('price')).toBe(0);
      }
      // The abort of the signal is an error of the generator, which nobody waits for anymore.
      expect(lateErrors).toEqual([]);
    });

    const failure = new Error('the connection was not released');
    const fail = (): never => {
      throw failure;
    };

    it.each([
      ['a generator', () => endless(fail)],
      [
        'an iterator',
        () => ({ [Symbol.asyncIterator]: () => ({ next: () => later({ done: false, value: 1 }), return: fail }) }),
      ],
      [
        'a Node.js stream',
        () =>
          new Readable({
            objectMode: true,
            read() {
              this.push({ id: 1 });
            },
            destroy(_error, callback) {
              callback(failure);
            },
          }),
      ],
      ['a web stream', () => new ReadableStream({ pull: controller => controller.enqueue({ id: 1 }), cancel: fail })],
    ])('gives a failure of the clean-up of %s to onLateError', async (_kind, open) => {
      result = open;
      const { response, leave } = visit('/given');
      await response;
      await leave();
      await settle();
      expect(lateErrors).toEqual([failure]);
    });
  });

  describe('a response without a body', () => {
    it('has the status and the headers of GET for HEAD, and ends the values after the first one', async () => {
      const source = new Source('a,b\n', 'c,d\n');
      result = () => source;
      const head = await fetch(`${server.url}/given/csv`, { method: 'HEAD' });
      await source.closed;
      expect(source.calls).toEqual(['next', 'return']);

      result = () => new Source('a,b\n', 'c,d\n');
      const { response, leave } = visit('/given/csv');
      const get = await response;
      for (const [name, value] of [
        ['content-type', 'text/csv; charset=utf-8'],
        ['cache-control', 'public'],
        ['content-length', null],
        ['etag', null],
      ] as const) {
        expect([name, head.headers.get(name), get.headers.get(name)]).toEqual([name, value, value]);
      }
      expect([head.status, get.status]).toEqual([200, 200]);
      await leave();
    });

    it('has the status of an error before the first value for HEAD', async () => {
      result = () => failingAfter([], new NotFoundError('No such report.'));
      const response = await fetch(`${server.url}/given`, { method: 'HEAD' });
      expect([response.status, response.headers.get('content-type')]).toEqual([404, PROBLEM_JSON]);
    });

    it.each([204, 205, 304])('ends the values after the first one for the status %i', async status => {
      const source = new Source(1, 2);
      result = () => source;
      const response = await fetch(`${server.url}/given/${status}`);
      expect([response.status, await response.text()]).toEqual([status, '']);
      expect(response.headers.get('transfer-encoding')).toBeNull();
      await source.closed;
      expect(source.calls).toEqual(['next', 'return']);
    });

    it.each([
      ['HEAD', '/given', 200],
      ['HEAD', '/given/204', 204],
      ['GET', '/given/204', 204],
      ['GET', '/given/205', 205],
      ['GET', '/given/304', 304],
    ])('closes a stream of bytes for %s %s', async (method, path, status) => {
      const { stream, closed } = silentStream(false, 'bytes');
      result = () => stream;
      const response = await fetch(`${server.url}${path}`, { method });
      expect([response.status, await response.text()]).toEqual([status, '']);
      expect(await closed).toBe('closed');
      expect(lateErrors).toEqual([]);
    });

    it.each(['/given/204', '/given/304'])('has no media type for %s', async path => {
      for (const open of [() => new Source(1), () => silentStream(false, 'bytes').stream]) {
        result = open;
        expect((await fetch(`${server.url}${path}`)).headers.get('content-type')).toBeNull();
      }
    });

    it.each([
      ['HEAD', '/given'],
      ['GET', '/given/204'],
    ])('gives a failure of the clean-up to onLateError for %s %s', async (method, path) => {
      const failure = new Error('the connection was not released');
      result = () =>
        endless(() => {
          throw failure;
        });
      expect((await fetch(`${server.url}${path}`, { method })).ok).toBe(true);
      await over;
      await settle();
      expect(lateErrors).toEqual([failure]);
    });
  });
});

describe('the middlewares around an action on Koa', () => {
  let source: Source;
  let steps: string[];
  let returned: PromiseWithResolvers<void>;
  let finished: PromiseWithResolvers<void>;

  @JsonController('/given')
  class GivenController {
    @Get('/')
    given(): Source {
      returned.resolve();
      return source;
    }
  }

  const server = serve(() => {
    const app = new Koa();
    app.use(async (_context, next) => {
      steps.push('before');
      await next();
      steps.push('after');
      finished.resolve();
    });
    return useKoaServer(app, { controllers: [GivenController] });
  });

  it('go on when the client leaves before the first value', async () => {
    source = new Source();
    steps = [];
    returned = Promise.withResolvers();
    finished = Promise.withResolvers();
    const client = new AbortController();
    const response = fetch(`${server.url}/given`, { signal: client.signal });
    await returned.promise;
    await later(undefined);
    expect(steps).toEqual(['before']);
    client.abort();
    await expect(response).rejects.toThrow('aborted');
    await finished.promise;
    expect(steps).toEqual(['before', 'after']);
    expect(source.calls).toEqual(['next', 'return']);
  });
});

describe('a client that leaves Koa over HTTP/2', () => {
  let source: Source;
  let called: PromiseWithResolvers<void>;
  let server: Http2Server;
  let session: ClientHttp2Session;

  @JsonController('/given')
  class GivenController {
    @Get('/')
    given(): Source {
      called.resolve();
      return source;
    }

    @Get('/too-late')
    async tooLate(@NodeResponse response: ServerResponse): Promise<Source> {
      const left = once(response, 'close');
      called.resolve();
      await left;
      return source;
    }
  }

  beforeAll(async () => {
    const app = createKoaServer({ controllers: [GivenController] });
    app.silent = true;
    const handle = app.callback();
    server = createServer((request, response) => void handle(request, response)).listen(0, '127.0.0.1');
    await once(server, 'listening');
    session = connect(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  });

  afterAll(async () => {
    session.destroy();
    server.close();
    await once(server, 'close');
  });

  it.each([
    ['while the next one is read', '/given', [1], ['next', 'next', 'return']],
    ['before the first one', '/given', [], ['next', 'return']],
    ['without reading any, when the action returns them too late', '/given/too-late', [1], ['return']],
  ])('ends the values once, %s', async (_when, path, values, calls) => {
    source = new Source(...values);
    called = Promise.withResolvers();
    const request = session.request({ ':path': path });
    await (path === '/given' && values.length > 0 ? once(request, 'response') : called.promise);
    await settle();
    request.close(constants.NGHTTP2_CANCEL);
    await source.closed;
    await settle();
    expect(source.calls).toEqual(calls);
  });
});
