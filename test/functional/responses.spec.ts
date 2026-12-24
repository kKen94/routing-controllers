import { createReadStream } from 'node:fs';
import { Readable, Stream } from 'node:stream';
import type Koa from 'koa';
import type { Context } from 'koa';
import type { Response as ExpressResponse } from 'express';
import { ContentType } from '../../src/decorators/content-type.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { Ctx } from '../../src/decorators/ctx.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Header } from '../../src/decorators/header.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Location } from '../../src/decorators/location.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { QueryParam } from '../../src/decorators/query-param.decorator';
import { Redirect } from '../../src/decorators/redirect.decorator';
import { Res } from '../../src/decorators/res.decorator';
import { UseAfter } from '../../src/decorators/use-after.decorator';
import { BadRequestError } from '../../src/http-error/bad-request-error';
import { HttpError } from '../../src/http-error/http-error';
import type { AnyClass } from '../../src/index';
import { createExpressServer } from '../../src/express';
import { defined } from '../utilities/defined';
import { drivers } from '../utilities/drivers';
import { ForeignReadable } from '../utilities/foreign-readable';
import { Listening, listen } from '../utilities/listen';
import { SERVER_ERROR } from '../utilities/problems';

// Responses of both drivers: streams, streams of the legacy Stream API, actions that answer by themselves (idea of
// #845), redirects, the headers of error responses, failures without a reason, the status of errors, and binary
// results.

/** What JavaScript takes for false, and Express for no error at all. */
const FALSY_REASONS = [undefined, null, false, 0, 0n, NaN, ''];

/** The chunks of a stream that is larger than what a response, and a stream, hold for a client. */
const LARGE_TEXT = [...'abcdefgh'].map(letter => letter.repeat(100_000));

@JsonController('/streams')
class StreamController {
  @Get('/missing-file')
  missingFile(): unknown {
    return createReadStream('/nonexistent/routing-controllers/file.txt');
  }

  @Get('/web')
  web(): unknown {
    return new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('from a web stream'));
        controller.close();
      },
    });
  }

  @Get('/node')
  node(): unknown {
    return Readable.from(['from ', 'a ', 'node ', 'stream']);
  }

  // A stream of the legacy API, as older stream libraries make them: it has pipe(), but neither destroy() nor
  // unpipe().
  @Get('/legacy')
  legacy(): unknown {
    const source = new Stream();
    setImmediate(() => {
      source.emit('data', 'from a legacy stream');
      source.emit('end');
    });
    return source;
  }

  // It closes as soon as it ended, while its last bytes still wait for the client.
  @Get('/legacy-large')
  legacyLarge(): unknown {
    const source = new Stream();
    setImmediate(() => {
      for (const letter of LARGE_TEXT) source.emit('data', letter);
      source.emit('end');
      source.emit('close');
    });
    return source;
  }

  @Get('/foreign-large')
  foreignLarge(): unknown {
    return new ForeignReadable(LARGE_TEXT);
  }

  @Get('/legacy-failing')
  legacyFailing(): unknown {
    const source = new Stream();
    setImmediate(() => source.emit('error', new Error('the legacy source failed')));
    return source;
  }

  // A legacy stream that sends data until it is destroyed. The bound on its chunks lets a driver that never destroys
  // it fail the test instead of keeping the process alive; the client leaves long before it.
  @Get('/legacy-endless')
  legacyEndless(): unknown {
    const source = Object.assign(new Stream(), {
      destroyed: false,
      destroy(): void {
        source.destroyed = true;
        source.emit('close');
      },
    });
    let chunks = 0;
    const send = (): void => {
      if (source.destroyed || chunks === 1_000_000) return;
      chunks += 1;
      source.emit('data', 'more legacy data ');
      setImmediate(send);
    };
    setImmediate(send);
    legacySources.push(source);
    return source;
  }

  @Get('/endless')
  endless(): unknown {
    const source = new Readable({
      read() {
        this.push('more data ');
      },
    });
    endlessSources.push(source);
    return source;
  }
}

// The sources of the endless streams, in the order of the requests.
const endlessSources: Readable[] = [];
const legacySources: (Stream & { destroyed: boolean })[] = [];

@Controller('/redirect')
class RedirectController {
  @Get('/next')
  @Redirect('/:target')
  next(@QueryParam('target') target: string): unknown {
    return { target };
  }

  @Get('/query')
  @Redirect('/search?to=:to')
  query(@QueryParam('to') to: string): unknown {
    return { to };
  }

  @Get('/zero')
  @Redirect('/users/:id')
  zero(): unknown {
    return { id: 0 };
  }

  @Get('/empty')
  @Redirect('/users/:id')
  empty(): unknown {
    return { id: '' };
  }

  @Get('/missing')
  @Redirect('/users/:id')
  missing(): unknown {
    return {};
  }

  @Get('/object')
  @Redirect('/users/:id')
  object(): unknown {
    return { id: { nested: true } };
  }

  @Get('/port')
  @Redirect('http://localhost:8080/users/:id')
  port(): unknown {
    return { id: 7 };
  }

  @Get('/string')
  @Redirect('/default')
  string(): string {
    return '/elsewhere';
  }

  @Get('/default')
  @Redirect('/default-target')
  default(): undefined {
    return undefined;
  }
}

@JsonController('/errors')
class ErrorController {
  @Get('/headers')
  @ContentType('text/csv')
  @Header('Cache-Control', 'public, max-age=86400')
  @Location('/reports/1')
  failing(): string {
    throw new Error('the report failed');
  }

  @Get('/headers-ok')
  @ContentType('text/csv')
  @Header('Cache-Control', 'public, max-age=86400')
  @Location('/reports/1')
  succeeding(): string {
    return 'a,b';
  }

  // On Koa, the headers of the action are set by the time its after middlewares run.
  @Get('/headers-after')
  @Header('Cache-Control', 'public, max-age=86400')
  @Location('/reports/1')
  @UseAfter(() => {
    throw new Error('the log failed');
  })
  failingAfter(): string {
    return 'a,b';
  }

  @Get('/no-reason')
  noReason(): Promise<string> {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a failure without a reason is the case under test
    return Promise.reject();
  }

  @Get('/falsy/:index')
  falsy(@Param('index') index: number): string {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- a failure without a reason is the case under test
    throw FALSY_REASONS[index];
  }

  @Get('/http-code-field')
  httpCodeField(): string {
    throw Object.assign(new Error('teapot'), { httpCode: 418 });
  }

  @Get('/http-error')
  httpError(): string {
    throw new HttpError(418, 'teapot');
  }

  @Get('/invalid-code')
  invalidCode(): string {
    throw new HttpError(1000, 'too high');
  }
}

@Controller('/text-errors')
class TextErrorController {
  @Get('/markup')
  markup(@QueryParam('name') name: string): string {
    throw new BadRequestError(`<b>${name}</b> is not a known name`);
  }
}

@Controller('/binary')
class BinaryController {
  @Get('/buffer')
  buffer(): Buffer {
    return Buffer.from('a buffer');
  }

  @Get('/bytes')
  bytes(): Uint8Array {
    return new TextEncoder().encode('some bytes');
  }
}

function answeringController(driver: string): AnyClass {
  if (driver === 'express') {
    @JsonController('/answered')
    class ExpressAnsweredController {
      @Get('/undefined')
      undefinedResult(@Res() response: ExpressResponse): undefined {
        response.json({ manual: true });
        return undefined;
      }

      // The response goes out on a later turn, as that of a proxy does.
      @Get('/returned')
      returned(@Res() response: ExpressResponse): ExpressResponse {
        setImmediate(() => response.json({ manual: true }));
        return response;
      }

      @Get('/other')
      otherResult(@Res() response: ExpressResponse): string {
        response.status(201).send('sent by the action');
        return 'ignored';
      }

      @Get('/failed')
      failedAfterAnswer(@Res() response: ExpressResponse): string {
        response.status(201).send('sent by the action');
        throw new Error('failed after answering');
      }
    }
    return ExpressAnsweredController;
  }
  @JsonController('/answered')
  class KoaAnsweredController {
    @Get('/undefined')
    undefinedResult(@Ctx() context: Context): undefined {
      context.body = { manual: true };
      return undefined;
    }

    @Get('/returned')
    returned(@Ctx() context: Context): Context {
      context.body = { manual: true };
      return context;
    }

    // Koa answers a null body with a 204.
    @Get('/null')
    nullBody(@Ctx() context: Context): undefined {
      context.body = null;
      return undefined;
    }

    @Get('/replaced')
    replacedBody(@Ctx() context: Context): unknown {
      context.body = { manual: true };
      return { returned: true };
    }

    @Get('/other')
    otherResult(@Ctx() context: Context): string {
      context.status = 201;
      context.res.end('sent by the action');
      return 'ignored';
    }

    @Get('/failed')
    failedAfterAnswer(@Ctx() context: Context): string {
      context.status = 201;
      context.res.end('sent by the action');
      throw new Error('failed after answering');
    }
  }
  return KoaAnsweredController;
}

describe.each(drivers)('responses on %s', (driver, create) => {
  let server: Listening;

  beforeAll(async () => {
    const app = create({
      controllers: [
        StreamController,
        RedirectController,
        ErrorController,
        TextErrorController,
        BinaryController,
        answeringController(driver),
      ],
      development: false,
    });
    // Koa logs the errors of the streams it pipes; the test expects them.
    if (driver === 'koa') (app as unknown as Koa).silent = true;
    server = await listen(app);
  });

  afterAll(() => server.close());

  describe('streams', () => {
    it('survives a stream that fails before its first byte', async () => {
      const outcome = await fetch(`${server.url}/streams/missing-file`).then(
        response => response.status,
        (error: unknown) => (error as Error).message,
      );
      // The Express driver answers it as an error of the action. Koa pipes the body itself, and closes the response
      // when the stream fails.
      expect(outcome).toBe(driver === 'express' ? 500 : 'fetch failed');
      expect((await fetch(`${server.url}/streams/node`)).status).toBe(200);
    });

    it('sends a web ReadableStream', async () => {
      const response = await fetch(`${server.url}/streams/web`);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('from a web stream');
    });

    it('sends a Node.js stream', async () => {
      expect(await (await fetch(`${server.url}/streams/node`)).text()).toBe('from a node stream');
    });

    it('sends a stream of the legacy Stream API, and keeps serving', async () => {
      const response = await fetch(`${server.url}/streams/legacy`);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('from a legacy stream');
      // The response has closed by now: closing it must not fail on a source without destroy().
      await new Promise(resolve => setImmediate(resolve));
      expect((await fetch(`${server.url}/streams/node`)).status).toBe(200);
    });

    it.each(['legacy', 'foreign'])('sends the whole of a large stream that is no Readable, for /%s', async kind => {
      const response = await fetch(`${server.url}/streams/${kind}-large`);
      expect(await response.text()).toBe(LARGE_TEXT.join(''));
    });

    it('survives a stream of the legacy Stream API that fails before its first byte', async () => {
      const outcome = await fetch(`${server.url}/streams/legacy-failing`).then(
        response => response.status,
        (error: unknown) => (error as Error).message,
      );
      // As for any stream: the Express driver answers it as an error of the action, and Koa closes the response.
      expect(outcome).toBe(driver === 'express' ? 500 : 'fetch failed');
      expect((await fetch(`${server.url}/streams/node`)).status).toBe(200);
    });

    it('stops a stream of the legacy Stream API that can be destroyed when the client leaves', async () => {
      const client = new AbortController();
      const response = await fetch(`${server.url}/streams/legacy-endless`, { signal: client.signal });
      expect(response.status).toBe(200);
      const source = defined(legacySources.at(-1), 'The stream of the action');
      const closed = new Promise(resolve => source.once('close', resolve));

      client.abort();

      await closed;
      expect(source.destroyed).toBe(true);
    });

    it('stops the stream when the client leaves', async () => {
      const client = new AbortController();
      const response = await fetch(`${server.url}/streams/endless`, { signal: client.signal });
      expect(response.status).toBe(200);
      const source = defined(endlessSources.at(-1), 'The stream of the action');
      const closed = new Promise(resolve => source.once('close', resolve));

      client.abort();

      await closed;
      expect(source.destroyed).toBe(true);
    });
  });

  describe('actions that answer by themselves', () => {
    it('keeps the answer of an action that returns nothing', async () => {
      const response = await fetch(`${server.url}/answered/undefined`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ manual: true });
    });

    it('keeps the answer of an action that returns the response of Express, or the context of Koa', async () => {
      const response = await fetch(`${server.url}/answered/returned`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ manual: true });
    });

    if (driver === 'koa') {
      it('answers a 204 for an action that sets a null body and returns nothing', async () => {
        const response = await fetch(`${server.url}/answered/null`);
        expect(response.status).toBe(204);
      });

      it('sends the result of an action rather than the body that it set before', async () => {
        const response = await fetch(`${server.url}/answered/replaced`);
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ returned: true });
      });
    }

    it('keeps the answer of an action that sent it and then failed', async () => {
      const response = await fetch(`${server.url}/answered/failed`);
      expect(response.status).toBe(201);
      expect(await response.text()).toBe('sent by the action');
      expect((await fetch(`${server.url}/streams/node`)).status).toBe(200);
    });

    it('keeps the answer of an action that sent it and returned something else', async () => {
      const response = await fetch(`${server.url}/answered/other`);
      expect(response.status).toBe(201);
      expect(await response.text()).toBe('sent by the action');
      // The server is still up.
      expect((await fetch(`${server.url}/answered/undefined`)).status).toBe(200);
    });
  });

  describe('redirects', () => {
    async function location(path: string): Promise<{ status: number; location: string | null }> {
      const response = await fetch(`${server.url}${path}`, { redirect: 'manual' });
      return { status: response.status, location: response.headers.get('location') };
    }

    it('encodes a value that would make the target another host', async () => {
      expect(await location('/redirect/next?target=%2Fevil.example%2Fx')).toEqual({
        status: 302,
        location: '/%2Fevil.example%2Fx',
      });
    });

    it('encodes a value that would add a query parameter', async () => {
      expect(await location('/redirect/query?to=a%26b%3Dc')).toEqual({ status: 302, location: '/search?to=a%26b%3Dc' });
    });

    it('takes 0 and the empty string as values', async () => {
      expect(await location('/redirect/zero')).toEqual({ status: 302, location: '/users/0' });
      expect(await location('/redirect/empty')).toEqual({ status: 302, location: '/users/' });
    });

    it('leaves a port alone', async () => {
      expect(await location('/redirect/port')).toEqual({ status: 302, location: 'http://localhost:8080/users/7' });
    });

    it('takes a returned string as the target, and the template otherwise', async () => {
      expect(await location('/redirect/string')).toEqual({ status: 302, location: '/elsewhere' });
      expect(await location('/redirect/default')).toEqual({ status: 302, location: '/default-target' });
    });

    it('answers a template without its value as a fault of the server', async () => {
      expect((await location('/redirect/missing')).status).toBe(500);
    });

    it('answers a value that is neither a string nor a number as a fault of the server', async () => {
      expect((await location('/redirect/object')).status).toBe(500);
    });
  });

  describe('error responses', () => {
    it('leave out the headers of the action', async () => {
      const response = await fetch(`${server.url}/errors/headers`, { redirect: 'manual' });
      expect(response.status).toBe(500);
      expect(response.headers.get('content-type')).not.toMatch(/csv/);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('location')).toBeNull();
    });

    if (driver === 'koa') {
      it('leave them out when an after middleware fails too, before the response goes out', async () => {
        const response = await fetch(`${server.url}/errors/headers-after`);
        expect(response.status).toBe(500);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(response.headers.get('location')).toBeNull();
      });
    }

    it('do not change the headers of a success', async () => {
      const response = await fetch(`${server.url}/errors/headers-ok`, { redirect: 'manual' });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toMatch(/^text\/csv/);
      expect(response.headers.get('cache-control')).toBe('public, max-age=86400');
      expect(response.headers.get('location')).toBe('/reports/1');
    });

    it('send the errors of text actions as plain text, never as HTML', async () => {
      const response = await fetch(`${server.url}/text-errors/markup?name=%3Cscript%3Ealert(1)%3C%2Fscript%3E`);
      expect(response.status).toBe(400);
      expect(response.headers.get('content-type')).toMatch(/^text\/plain/);
      expect(await response.text()).toContain('<b><script>alert(1)</script></b> is not a known name');
    });

    it('answer a failure without a reason as a 500', async () => {
      for (const path of ['no-reason', ...FALSY_REASONS.map((_reason, index) => `falsy/${index}`)]) {
        const response = await fetch(`${server.url}/errors/${path}`);
        expect([response.status, await response.json()]).toEqual([500, SERVER_ERROR]);
      }
    });

    it('take the status of an HttpError only', async () => {
      expect((await fetch(`${server.url}/errors/http-error`)).status).toBe(418);
      expect((await fetch(`${server.url}/errors/http-code-field`)).status).toBe(500);
      expect((await fetch(`${server.url}/errors/invalid-code`)).status).toBe(500);
    });
  });

  describe('binary results', () => {
    it('sends a Buffer and a Uint8Array as they are', async () => {
      expect(await (await fetch(`${server.url}/binary/buffer`)).text()).toBe('a buffer');
      expect(await (await fetch(`${server.url}/binary/bytes`)).text()).toBe('some bytes');
    });
  });
});

describe('streams on Express', () => {
  let server: Listening | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it('closes a response that the action cut short by failing after its first part', async () => {
    @Controller('/partial')
    class PartialController {
      @Get('/')
      async partial(@Res() response: ExpressResponse): Promise<string> {
        // The action fails once its first part is out, so that the client has the headers.
        await new Promise(resolve => response.write('the first part', resolve));
        throw new Error('the action failed after its first part');
      }
    }

    server = await listen(createExpressServer({ controllers: [PartialController, StreamController] }));
    const response = await fetch(`${server.url}/partial`);
    expect(response.status).toBe(200);
    // The client sees a failure, never a short body it could take for a whole one.
    await expect(response.text()).rejects.toThrow('terminated');
    expect((await fetch(`${server.url}/streams/node`)).status).toBe(200);
  });

  it('closes the response of a stream that fails after its first byte', async () => {
    let failSource: (() => void) | undefined;

    @Controller('/broken')
    class BrokenStreamController {
      @Get('/')
      broken(): Readable {
        const source = new Readable({
          read() {
            // The test pushes the data and fails the source itself.
          },
        });
        source.push('the first part');
        failSource = () => source.destroy(new Error('the source failed'));
        return source;
      }
    }

    server = await listen(createExpressServer({ controllers: [BrokenStreamController, StreamController] }));
    const response = await fetch(`${server.url}/broken`);
    expect(response.status).toBe(200);
    // The source fails only once the client has the headers, which go out with the first part: a failure before them
    // is answered with an error status instead.
    if (failSource === undefined) throw new Error('The action has not run.');
    failSource();
    // The client sees a failure, never a short body it could take for a whole one.
    await expect(response.text()).rejects.toThrow('terminated');
    expect((await fetch(`${server.url}/streams/node`)).status).toBe(200);
  });
});
