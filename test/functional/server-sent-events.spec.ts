import { EventEmitter, on, once } from 'node:events';
import type { ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { Exclude } from '@kken94/class-transformer';
import type { NextFunction, Request, Response as ExpressResponse } from 'express';
import Koa from 'koa';
import type { Context, Next } from 'koa';
import { ContentType } from '../../src/decorators/content-type.decorator';
import { createParamDecorator } from '../../src/decorators/create-param-decorator.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Header } from '../../src/decorators/header.decorator';
import { HeaderParam } from '../../src/decorators/header-param.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import type { Action, ErrorFormatter, ServerSentEvent } from '../../src/index';
import { drivers } from '../utilities/drivers';
import { listen, serve } from '../utilities/listen';
import type { Listenable } from '../utilities/listen';
import { SERVER_ERROR } from '../utilities/problems';
import { later } from '../utilities/requests';

// An action whose media type is `text/event-stream` sends the values of an async iterable as server-sent events. The
// text of an event has its own tests, in test/unit/server-sent-event.spec.ts.

/** A signal that aborts when the client leaves, as the guide makes it, for the two frameworks. */
const ClientSignal = createParamDecorator({
  value: (action: Action) => {
    const left = new AbortController();
    const response = action.context === undefined ? action.response : (action.context as Context).res;
    (response as ServerResponse).once('close', () => {
      left.abort();
    });
    return left.signal;
  },
});

/** Reads the text of a response as it comes. */
function reading(response: Response): { until: (end: string) => Promise<string> } {
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  return {
    /** Gives what comes until the text ends as the test says. */
    until: async end => {
      let text = '';
      while (!text.endsWith(end)) {
        const chunk = await reader?.read();
        if (chunk?.value === undefined) throw new Error(`The response ended after ${JSON.stringify(text)}.`);
        text += chunk.value;
      }
      return text;
    },
  };
}

describe.each(drivers)('the server-sent events of an action on %s', (driver, create) => {
  const prices = new EventEmitter();
  const errors: unknown[] = [];
  const errorFormatter: ErrorFormatter = (error, _action, response) => {
    errors.push(error);
    return response;
  };

  /** A middleware before the action that sets the headers of the events itself. */
  const setHeaders =
    driver === 'express'
      ? (_request: Request, response: ExpressResponse, next: NextFunction) => {
          response.set({ 'Cache-Control': 'private', 'X-Accel-Buffering': 'yes' });
          next();
        }
      : (context: Context, next: Next) => {
          context.set({ 'Cache-Control': 'private', 'X-Accel-Buffering': 'yes' });
          return next();
        };

  class Price {
    amount: number;

    @Exclude()
    source = 'secret';

    constructor(amount: number) {
      this.amount = amount;
    }
  }

  @JsonController('/prices')
  class PriceController {
    @Get('/events')
    @ContentType('text/event-stream')
    async *events(
      @ClientSignal signal: AbortSignal,
      @HeaderParam('last-event-id') lastEventId?: number,
    ): AsyncGenerator<ServerSentEvent> {
      yield { comment: 'open' };
      if (lastEventId !== undefined) yield { comment: `after ${lastEventId}` };
      for await (const [price] of on(prices, 'change', { signal })) {
        const { id, amount } = price as { id: number; amount: number };
        yield { event: 'price', id, data: new Price(amount) };
      }
    }

    @Get('/strings')
    @ContentType('text/event-stream')
    async *strings(): AsyncGenerator<string> {
      yield 'one\ntwo';
      yield await later('data: three\n\n');
    }

    @Get('/formatted')
    @ContentType('text/event-stream')
    formatted(): Readable {
      return Readable.from(['data: one\n\n', 'data: two\n\n']);
    }

    @Get('/none')
    @ContentType('text/event-stream')
    async *none(): AsyncGenerator<string> {
      // No event to send.
    }

    @Get('/one')
    one(): Price {
      return new Price(5);
    }

    @Get('/header')
    @Header('content-type', 'text/event-stream; charset=utf-8')
    @Header('Cache-Control', 'no-cache')
    header(): AsyncIterable<string> {
      return this.strings();
    }

    @Get('/middleware')
    @ContentType('text/event-stream')
    @UseBefore(setHeaders)
    middleware(): AsyncIterable<string> {
      return this.strings();
    }

    @Get('/no-event')
    @ContentType('text/event-stream')
    async *noEvent(): AsyncGenerator<unknown> {
      yield await later({ amount: 5 });
    }

    @Get('/lines')
    @ContentType('application/x-ndjson')
    lines(): AsyncIterable<string> {
      return this.strings();
    }
  }

  /** An Observable, as those of RxJS look. */
  const observable = { pipe: () => observable, subscribe: () => undefined };

  const results: Record<string, () => unknown> = {
    observable: () => observable,
    list: () => [{ data: 1 }],
    generator: () => [{ data: 1 }].values(),
    event: () => ({ data: 1 }),
    number: () => 5,
    text: () => 'data: 1\n\n',
    bytes: () => Buffer.from('data: 1\n\n'),
    null: () => null,
    undefined: () => undefined,
  };

  @JsonController('/results')
  class ResultController {
    @Get('/:kind')
    @ContentType('text/event-stream')
    result(@Param('kind') kind: string): unknown {
      return results[kind]?.();
    }
  }

  /** The codes of the errors that Koa emits on its application. */
  const koaErrors: unknown[] = [];

  function createApp(): Listenable {
    const app: Listenable = create({ controllers: [PriceController, ResultController], errorFormatter });
    if (app instanceof Koa) app.on('error', (error: NodeJS.ErrnoException) => koaErrors.push(error.code));
    return app;
  }

  const server = serve(createApp);

  beforeEach(() => {
    errors.length = 0;
    koaErrors.length = 0;
  });

  /** Waits until as many actions listen to the prices. */
  async function listeners(count: number): Promise<void> {
    while (prices.listenerCount('change') !== count) await later(undefined);
  }

  it('go out as soon as the action gives them, until the client leaves', async () => {
    const client = new AbortController();
    const response = await fetch(`${server.url}/prices/events`, {
      headers: { 'last-event-id': '6' },
      signal: client.signal,
    });
    expect([response.status, response.headers.get('content-type')]).toEqual([
      200,
      expect.stringMatching(/^text\/event-stream(; charset=utf-8)?$/),
    ]);
    const text = reading(response);
    // The first comment opens the response before the first price.
    expect(await text.until(': after 6\n\n')).toBe(': open\n\n: after 6\n\n');
    await listeners(1);
    for (const id of [7, 8]) {
      prices.emit('change', { id, amount: id * 10 });
      const event = `event: price\nid: ${id}\ndata: {"amount":${id * 10}}\n\n`;
      expect(await text.until(event)).toBe(event);
    }

    client.abort();
    await listeners(0);
    expect(errors).toEqual([]);
    // Koa tells its application of each client that leaves a stream.
    expect(koaErrors).toEqual(driver === 'koa' ? ['ERR_STREAM_PREMATURE_CLOSE'] : []);
  });

  it('keep a server open, until it closes its connections', async () => {
    const { url, server: nodeServer } = await listen(createApp());
    const text = reading(await fetch(`${url}/prices/events`));
    await text.until(': open\n\n');
    await listeners(1);
    const closed = once(nodeServer, 'close').then(() => 'closed');
    nodeServer.close();
    expect(await Promise.race([closed, later('open')])).toBe('open');

    nodeServer.closeAllConnections();
    expect(await closed).toBe('closed');
    await expect(text.until('\n')).rejects.toThrow('terminated');
    await listeners(0);
  });

  it('are the strings of a generator as data, line by line, and the text of a stream as it is', async () => {
    expect(await (await fetch(`${server.url}/prices/strings`)).text()).toBe(
      'data: one\ndata: two\n\ndata: data: three\ndata: \ndata: \n\n',
    );
    expect(await (await fetch(`${server.url}/prices/formatted`)).text()).toBe('data: one\n\ndata: two\n\n');
    expect(await (await fetch(`${server.url}/prices/none`)).text()).toBe('');
  });

  it.each(['strings', 'formatted', 'none'])('are neither stored nor held back on the way, for /%s', async path => {
    const { headers } = await fetch(`${server.url}/prices/${path}`);
    expect(headers.get('cache-control')).toBe('no-store, no-transform');
    expect(headers.get('x-accel-buffering')).toBe('no');
  });

  it('keep the headers that the action or a middleware sets', async () => {
    const byAction = await fetch(`${server.url}/prices/header`);
    expect(byAction.headers.get('cache-control')).toBe('no-cache');
    expect(byAction.headers.get('x-accel-buffering')).toBe('no');
    expect(await byAction.text()).toContain('data: one\n');
    const byMiddleware = await fetch(`${server.url}/prices/middleware`);
    expect(byMiddleware.headers.get('cache-control')).toBe('private');
    expect(byMiddleware.headers.get('x-accel-buffering')).toBe('yes');
  });

  it('are the only values with these headers', async () => {
    const { headers } = await fetch(`${server.url}/prices/lines`);
    expect([headers.get('cache-control'), headers.get('x-accel-buffering')]).toEqual([null, null]);
  });

  it('never go out as a 200 without an event, for a result that is no async iterable', async () => {
    for (const [kind, name] of [
      ['observable', 'an object'],
      ['list', 'an array'],
      ['generator', 'an object'],
      ['event', 'an object'],
      ['number', 'a number'],
    ]) {
      errors.length = 0;
      const response = await fetch(`${server.url}/results/${kind}`);
      expect([response.status, await response.json()]).toEqual([500, SERVER_ERROR]);
      expect(errors).toEqual([
        new TypeError(
          `ResultController.result: a text/event-stream response takes an async iterable of events, such as the ` +
            'result of an async * method, or events that are already written, in a text or a stream, not ' +
            `${name}.`,
        ),
      ]);
    }
  });

  it('are what the application wrote itself, or nothing', async () => {
    for (const kind of ['text', 'bytes']) {
      const response = await fetch(`${server.url}/results/${kind}`);
      expect([response.status, await response.text()]).toEqual([200, 'data: 1\n\n']);
    }
    expect((await fetch(`${server.url}/results/null`)).status).toBe(204);
    expect((await fetch(`${server.url}/results/undefined`)).status).toBe(404);
  });

  it('answer a first value that is no event as an error of a JSON action', async () => {
    const response = await fetch(`${server.url}/prices/no-event`);
    expect([response.status, await response.json()]).toEqual([500, SERVER_ERROR]);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(errors).toEqual([
      new TypeError(
        'PriceController.noEvent: a value of a text/event-stream response must be a string, or an object with some of the fields ' +
          'comment, event, id, retry, data, not one with amount: put the value in data.',
      ),
    ]);
  });
});
