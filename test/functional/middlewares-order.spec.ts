import { once } from 'node:events';
import { Readable } from 'node:stream';
import type { NextFunction, Request, Response } from 'express';
import type { Context, Next } from 'koa';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { UseAfter } from '../../src/decorators/use-after.decorator';
import type { ExpressMiddlewareInterface } from '../../src/express/interfaces/express-middleware.interface';
import { createExpressServer } from '../../src/express';
import { createKoaServer } from '../../src/koa';
import type { KoaMiddlewareInterface } from '../../src/koa';
import { ForeignReadable } from '../utilities/foreign-readable';
import { serve } from '../utilities/listen';
import { later } from '../utilities/requests';

@Controller()
class ExpressMiddlewareController {
  @Get('/test')
  test(): string {
    return 'OK';
  }
}

describe('middlewares order', () => {
  let middlewaresOrder: number[];

  beforeEach(() => {
    middlewaresOrder = [];
  });

  describe('loaded direct from array', () => {
    @Middleware({ type: 'after' })
    class ThirdAfterMiddleware implements ExpressMiddlewareInterface {
      use(request: Request, response: Response, next: NextFunction): void {
        middlewaresOrder.push(3);
        next();
      }
    }

    @Middleware({ type: 'after' })
    class FirstAfterMiddleware implements ExpressMiddlewareInterface {
      use(request: Request, response: Response, next: NextFunction): void {
        middlewaresOrder.push(1);
        next();
      }
    }

    @Middleware({ type: 'after' })
    class SecondAfterMiddleware implements ExpressMiddlewareInterface {
      use(request: Request, response: Response, next: NextFunction): void {
        middlewaresOrder.push(2);
        next();
      }
    }

    const server = serve(() =>
      createExpressServer({
        controllers: [ExpressMiddlewareController],
        middlewares: [FirstAfterMiddleware, SecondAfterMiddleware, ThirdAfterMiddleware],
      }),
    );

    it('should call middlewares in order defined by items order', async () => {
      const response = await fetch(`${server.url}/test`);
      expect(response.status).toBe(200);
      expect(middlewaresOrder).toEqual([1, 2, 3]);
    });
  });

  describe('specified by priority option', () => {
    @Middleware({ type: 'after', priority: 0 })
    class ThirdAfterMiddleware implements ExpressMiddlewareInterface {
      use(request: Request, response: Response, next: NextFunction): void {
        middlewaresOrder.push(3);
        next();
      }
    }

    @Middleware({ type: 'after', priority: 8 })
    class FirstAfterMiddleware implements ExpressMiddlewareInterface {
      use(request: Request, response: Response, next: NextFunction): void {
        middlewaresOrder.push(1);
        next();
      }
    }

    @Middleware({ type: 'after', priority: 4 })
    class SecondAfterMiddleware implements ExpressMiddlewareInterface {
      use(request: Request, response: Response, next: NextFunction): void {
        middlewaresOrder.push(2);
        next();
      }
    }

    const server = serve(() =>
      createExpressServer({
        controllers: [ExpressMiddlewareController],
        middlewares: [SecondAfterMiddleware, ThirdAfterMiddleware, FirstAfterMiddleware],
      }),
    );

    it('should call middlewares in order defined by priority parameter of decorator', async () => {
      const response = await fetch(`${server.url}/test`);
      expect(response.status).toBe(200);
      expect(middlewaresOrder).toEqual([1, 2, 3]);
    });
  });
});

describe('the after middlewares of an action that sends bytes or a stream on Express', () => {
  /** Each step that ran, with how much of the response was out: 'finished' once Node.js told that all of it was. */
  let steps: string[];
  /** Whether the last response emitted `finish`. Its `writableFinished` can be true before, on Node.js 22. */
  let isFinished: boolean;
  let closed: Promise<void>;
  /** The stream of an action that sends a first part, then waits for the test. */
  let source: Readable;
  /** Settles when the action whose values never come is called. */
  let silentCall: PromiseWithResolvers<void>;

  beforeEach(() => {
    steps = [];
    silentCall = Promise.withResolvers();
  });

  function record(name: string) {
    return (_request: Request, response: Response, next: NextFunction): void => {
      const state = isFinished ? 'finished' : response.writableEnded ? 'ended' : 'open';
      steps.push(`${name}: ${state}`);
      next();
    };
  }

  /** Tells when a response was sent whole, and when the connection is done with it, sent or not: its last event. */
  @Middleware({ type: 'before' })
  class WatchingResponse implements ExpressMiddlewareInterface {
    use(_request: Request, response: Response, next: NextFunction): void {
      isFinished = false;
      response.once('finish', () => {
        isFinished = true;
      });
      closed = new Promise(resolve => {
        response.once('close', resolve);
      });
      next();
    }
  }

  @Middleware({ type: 'after' })
  class GlobalAfter implements ExpressMiddlewareInterface {
    use(request: Request, response: Response, next: NextFunction): void {
      record('global')(request, response, next);
    }
  }

  @Controller('/sent')
  @UseAfter(record('@UseAfter()'))
  class SendingController {
    @Get('/buffer')
    buffer(): Buffer {
      return Buffer.from('whole');
    }

    @Get('/typed-array')
    typedArray(): Uint8Array {
      return new TextEncoder().encode('whole');
    }

    @Get('/stream')
    stream(): Readable {
      return Readable.from([Buffer.from('who'), Buffer.from('le')]);
    }

    @Get('/async-iterable')
    async *asyncIterable(): AsyncGenerator<string> {
      yield 'who';
      yield await later('le');
    }

    @Get('/web-stream')
    webStream(): ReadableStream<Uint8Array> {
      return new Blob(['whole']).stream();
    }

    @Get('/foreign-stream')
    foreignStream(): ForeignReadable {
      return new ForeignReadable(['who', 'le']);
    }

    // Never gives a value.
    @Get('/silent')
    silent(): AsyncIterable<string> {
      silentCall.resolve();
      return { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => undefined) }) };
    }

    @Get('/failed-first')
    failedFirst(): Readable {
      return new Readable({
        read() {
          this.destroy(new Error('the source failed before its first byte'));
        },
      });
    }

    @Get('/waiting')
    waiting(): Readable {
      source = new Readable({
        read() {
          // The test reads the first part, then fails the source, or leaves.
        },
      });
      source.push('a first part');
      return source;
    }
  }

  const server = serve(() => {
    const app = createExpressServer({ controllers: [SendingController], middlewares: [WatchingResponse, GlobalAfter] });
    // What the application adds after the routes, such as its 404 handler, is for the requests that no action answers.
    app.use(record('application'));
    return app;
  });

  it.each([
    ['buffer', 'ended'],
    ['typed-array', 'ended'],
    ['stream', 'finished'],
    ['async-iterable', 'finished'],
    ['web-stream', 'finished'],
    ['foreign-stream', 'finished'],
  ])('run once the %s was sent whole', async (path, state) => {
    const response = await fetch(`${server.url}/sent/${path}`);
    expect(await response.text()).toBe('whole');
    await closed;
    expect(steps).toEqual([`@UseAfter(): ${state}`, `global: ${state}`]);
  });

  it.each(['stream', 'async-iterable'])('run for a HEAD of the %s, once its headers were sent', async path => {
    expect((await fetch(`${server.url}/sent/${path}`, { method: 'HEAD' })).status).toBe(200);
    await closed;
    expect(steps).toEqual(['@UseAfter(): finished', 'global: finished']);
  });

  it('do not run for a stream that fails before its first byte, which is answered as an error', async () => {
    const response = await fetch(`${server.url}/sent/failed-first`);
    expect([response.status, await response.text()]).toEqual([500, 'Internal Server Error']);
    await closed;
    expect(steps).toEqual([]);
  });

  it('do not run for a stream that fails later, which cuts the response', async () => {
    const response = await fetch(`${server.url}/sent/waiting`);
    source.destroy(new Error('the source failed after its first byte'));
    await expect(response.text()).rejects.toThrow('terminated');
    await closed;
    expect(steps).toEqual([]);
  });

  it('do not run when the client leaves before the end of the stream, which stops', async () => {
    const client = new AbortController();
    const response = await fetch(`${server.url}/sent/waiting`, { signal: client.signal });
    const stopped = once(source, 'close');
    client.abort();
    await expect(response.text()).rejects.toThrow('aborted');
    await Promise.all([closed, stopped]);
    expect(steps).toEqual([]);
  });

  it('do not run when the client leaves before the first value of an async iterable', async () => {
    const client = new AbortController();
    const response = fetch(`${server.url}/sent/silent`, { signal: client.signal });
    await silentCall.promise;
    client.abort();
    await expect(response).rejects.toThrow('aborted');
    await closed;
    await later(undefined);
    expect(steps).toEqual([]);
  });
});

describe('the after middlewares of an action that sends bytes or a stream on Koa', () => {
  const bodies: [name: string, body: unknown, isOut: boolean][] = [];

  @Middleware({ type: 'after' })
  class GlobalAfter implements KoaMiddlewareInterface {
    use(context: Context, next: Next): Promise<unknown> {
      bodies.push(['global', context.body, context.headerSent]);
      return next();
    }
  }

  const buffer = Buffer.from('whole');
  let stream: Readable;

  @Controller('/sent')
  @UseAfter((context: Context, next: Next) => {
    bodies.push(['@UseAfter()', context.body, context.headerSent]);
    return next();
  })
  class SendingController {
    @Get('/buffer')
    buffer(): Buffer {
      return buffer;
    }

    @Get('/stream')
    stream(): Readable {
      stream = Readable.from([buffer], { objectMode: false });
      return stream;
    }

    @Get('/async-iterable')
    async *asyncIterable(): AsyncGenerator<string> {
      yield 'who';
      yield await later('le');
    }

    @Get('/failing')
    failing(): never {
      throw new Error('the action failed');
    }
  }

  const server = serve(() => createKoaServer({ controllers: [SendingController], middlewares: [GlobalAfter] }));

  beforeEach(() => {
    bodies.length = 0;
  });

  it('run before the body goes out, and read it from the context', async () => {
    for (const [path, body] of [
      ['buffer', () => buffer],
      ['stream', () => stream],
    ] as const) {
      bodies.length = 0;
      const response = await fetch(`${server.url}/sent/${path}`);
      expect(await response.text()).toBe('whole');
      expect(bodies.map(([name, , isOut]) => [name, isOut])).toEqual([
        ['@UseAfter()', false],
        ['global', false],
      ]);
      for (const [, seen] of bodies) expect(seen).toBe(body());
    }
  });

  it('get the values of an async iterable as the stream that goes out', async () => {
    expect(await (await fetch(`${server.url}/sent/async-iterable`)).text()).toBe('whole');
    expect(bodies).toEqual([
      ['@UseAfter()', expect.any(Readable), false],
      ['global', expect.any(Readable), false],
    ]);
  });

  it('do not run for an error of the action', async () => {
    expect((await fetch(`${server.url}/sent/failing`)).status).toBe(500);
    expect(bodies).toEqual([]);
  });
});
