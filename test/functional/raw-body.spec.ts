import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import { gzipSync } from 'node:zlib';
import { IsInt, IsString } from '@kken94/class-validator';
import { bodyParser } from '@koa/bodyparser';
import express from 'express';
import type { NextFunction, Request, Response as ExpressResponse } from 'express';
import Koa from 'koa';
import type { Context, Next } from 'koa';
import { All } from '../../src/decorators/all.decorator';
import { Authorized } from '../../src/decorators/authorized.decorator';
import { Body } from '../../src/decorators/body.decorator';
import { BodyParam } from '../../src/decorators/body-param.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { createParamDecorator } from '../../src/decorators/create-param-decorator.decorator';
import { HeaderParam } from '../../src/decorators/header-param.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { OnUndefined } from '../../src/decorators/on-undefined.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { RawBody } from '../../src/decorators/raw-body.decorator';
import { Req } from '../../src/decorators/req.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import { UnauthorizedError } from '../../src/index';
import type { Action, ErrorFormatter } from '../../src/index';
import { createExpressServer, useExpressServer } from '../../src/express';
import { createKoaServer, useKoaServer } from '../../src/koa';
import { drivers, driversBehindMiddleware } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { problem } from '../utilities/problems';
import { chunkedRequest, jsonRequest, postWithoutBytes, readBytes } from '../utilities/requests';

// @RawBody() gives an action the bytes of the body as the client sent them, once decompressed (#1554): alone, for any
// media type, and next to the decorators that read the parsed body, without changing what these receive.

const PAYLOAD_TOO_LARGE = problem(413, 'PayloadTooLargeError', 'The request body is too large.');
const UNSUPPORTED = problem(415, 'UnsupportedMediaTypeError', 'The media type of the request body is not supported.');
const REQUIRED = problem(400, 'ParamRequiredError', 'Request body is required.');

/** Answers an error with its message, for the errors of the server, whose message no response shows. */
const showError: ErrorFormatter = (error, _action, response) => ({
  ...response,
  body: { message: (error as Error).message },
});

/** What an action tells of the value of its parameter: whether it is a Buffer, and its bytes. */
function told(raw: Buffer): { isBuffer: boolean; hex: string } {
  return { isBuffer: Buffer.isBuffer(raw), hex: raw.toString('hex') };
}

/** The signature that a client sends with these bytes. */
function signatureOf(bytes: Uint8Array | string): string {
  return createHmac('sha256', 'a secret of the test').update(bytes).digest('hex');
}

/** What `told()` gives for these bytes. */
function bytesOf(bytes: Uint8Array | string): { isBuffer: true; hex: string } {
  return { isBuffer: true, hex: Buffer.from(bytes).toString('hex') };
}

/** The options of a parser of the driver that accept JSON bodies up to the given limit. */
function jsonLimit(driver: 'express' | 'koa', limit: string): object {
  return driver === 'express' ? { limit } : { jsonLimit: limit };
}

class NewUser {
  @IsString()
  name: string;
}

const Name = createParamDecorator({ body: true, value: (_action, body) => (body as { name?: unknown }).name });

@JsonController('/raw')
class RawController {
  @All('/')
  raw(@RawBody() raw: Buffer): unknown {
    return told(raw);
  }

  @Post('/required')
  required(@RawBody({ required: true }) raw: Buffer): unknown {
    return told(raw);
  }

  @Post('/request')
  request(@RawBody() raw: Buffer, @Req() request: Pick<Request, 'body' | 'headers'>): unknown {
    return {
      ...told(raw),
      body: told(request.body as Buffer),
      type: request.headers['content-type'] ?? 'none',
    };
  }

  @Post('/with-body')
  withBody(@RawBody() raw: Buffer, @Body() user: NewUser): unknown {
    return { ...told(raw), name: user.name, isUser: user instanceof NewUser };
  }

  @Post('/with-body-param')
  withBodyParam(@BodyParam('name') name: string, @RawBody() raw: Buffer): unknown {
    return { ...told(raw), name };
  }

  @Post('/with-custom')
  withCustom(@Name name: string, @RawBody() raw: Buffer): unknown {
    return { ...told(raw), name };
  }
}

@Controller('/text')
class RawTextController {
  @Post('/raw')
  raw(@RawBody() raw: Buffer): string {
    return JSON.stringify(told(raw));
  }

  @Post('/with-body')
  withBody(@RawBody() raw: Buffer, @Body({ type: String }) body: unknown): string {
    return JSON.stringify({ ...told(raw), body });
  }
}

const everyByte = Uint8Array.from({ length: 256 }, (_value, index) => index);
const json = '{"name":"Zoë"}';

describe.each(drivers)('@RawBody() on %s', (driver, create) => {
  const server = serve(() =>
    create({
      controllers: [RawController, RawTextController],
      development: false,
      // Express parses text in an action that is not JSON, and Koa only when it is asked to.
      ...(driver === 'koa' && { bodyParser: { enableTypes: ['json', 'form', 'text'] } }),
    }),
  );

  async function post(path: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
    const response = await fetch(`${server.url}${path}`, { method: 'POST', ...init });
    return { status: response.status, body: await response.json() };
  }

  describe('alone', () => {
    it.each<[string, RequestInit, Uint8Array | string]>([
      ['JSON', { headers: { 'content-type': 'application/json' }, body: json }, json],
      ['JSON sent in chunks', chunkedRequest('{"name":', '"Ada"}'), '{"name":"Ada"}'],
      ['JSON that is malformed', { headers: { 'content-type': 'application/json' }, body: '{"name":' }, '{"name":'],
      ['a form', { body: new URLSearchParams({ a: '1' }) }, 'a=1'],
      ['binary data', { headers: { 'content-type': 'application/x-protobuf' }, body: everyByte }, everyByte],
      ['a body without a media type', { body: everyByte }, everyByte],
      ['a body with a malformed media type', { headers: { 'content-type': 'foo' }, body: everyByte }, everyByte],
      ['a text with a byte order mark', { headers: { 'content-type': 'text/plain' }, body: '\ufeffa' }, '\ufeffa'],
      [
        'a compressed body, decompressed',
        {
          headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' },
          body: new Uint8Array(gzipSync(json)),
        },
        json,
      ],
    ])('gives the bytes of %s, whatever the action', async (_label, init, bytes) => {
      expect(await post('/raw', init)).toEqual({ status: 200, body: bytesOf(bytes) });
      if (init.body instanceof ReadableStream) return;
      expect(await post('/text/raw', init)).toEqual({ status: 200, body: bytesOf(bytes) });
    });

    it('gives an empty Buffer without a body, and answers a 400 when it is required', async () => {
      const empty = { status: 200, body: { isBuffer: true, hex: '' } };
      expect(await post('/raw', { method: 'GET' })).toEqual(empty);
      // fetch sends a POST without a body with `Content-Length: 0`.
      expect(await post('/raw', {})).toEqual(empty);
      expect(await (await postWithoutBytes(`${server.url}/raw`)).json()).toEqual(empty.body);

      expect(await post('/raw/required', {})).toEqual({ status: 400, body: REQUIRED });
      expect(await (await postWithoutBytes(`${server.url}/raw/required`)).json()).toEqual(REQUIRED);
      expect(await post('/raw/required', { body: 'a' })).toEqual({ status: 200, body: bytesOf('a') });
    });

    it('leaves the bytes as the body of the request, and its headers unchanged', async () => {
      for (const type of ['text/csv', 'foo', undefined]) {
        const headers: Record<string, string> = type === undefined ? {} : { 'content-type': type };
        expect(await post('/raw/request', { headers, body: new Uint8Array([1, 255]) })).toEqual({
          status: 200,
          body: { ...bytesOf(new Uint8Array([1, 255])), body: bytesOf(new Uint8Array([1, 255])), type: type ?? 'none' },
        });
      }
    });

    it('answers a body that cannot be decompressed as @Body() does', async () => {
      const corrupt = await post('/raw', { headers: { 'content-encoding': 'gzip' }, body: 'not gzip' });
      expect(corrupt).toEqual({
        status: 400,
        body: problem(400, 'BadRequestError', 'The request body cannot be parsed.'),
      });
      const unknown = await post('/raw', { headers: { 'content-encoding': 'zip' }, body: 'a' });
      expect(unknown).toEqual({
        status: 415,
        body: problem(415, 'HttpError', 'The request body cannot be read.'),
      });
    });

    it('takes bodies up to the default limit of JSON bodies', async () => {
      // 100kb on Express, 1mb on Koa.
      const limit = driver === 'express' ? 100 * 1024 : 1024 * 1024;
      const largest = await post('/raw', { body: 'x'.repeat(limit) });
      expect(largest.status).toBe(200);
      expect(await post('/raw', { body: 'x'.repeat(limit + 1) })).toEqual({ status: 413, body: PAYLOAD_TOO_LARGE });
      // The limit is on the bytes that the action would receive.
      const bomb = new Uint8Array(gzipSync(Buffer.alloc(limit + 1)));
      expect(await post('/raw', { headers: { 'content-encoding': 'gzip' }, body: bomb })).toEqual({
        status: 413,
        body: PAYLOAD_TOO_LARGE,
      });
    });
  });

  describe('next to the parsed body', () => {
    it('gives the bytes, and the other decorators what they receive without it', async () => {
      const ada = jsonRequest({ name: 'Ada' });
      const bytes = bytesOf('{"name":"Ada"}');
      expect(await post('/raw/with-body', ada)).toEqual({ status: 200, body: { ...bytes, name: 'Ada', isUser: true } });
      expect(await post('/raw/with-body-param', ada)).toEqual({ status: 200, body: { ...bytes, name: 'Ada' } });
      expect(await post('/raw/with-custom', ada)).toEqual({ status: 200, body: { ...bytes, name: 'Ada' } });
    });

    it('keeps the 400 of an invalid body, and the 415 of one that is not JSON', async () => {
      const invalid = await post('/raw/with-body', jsonRequest({ name: 1 }));
      expect(invalid).toMatchObject({ status: 400, body: { name: 'ParamValidationError' } });
      for (const path of ['/raw/with-body', '/raw/with-body-param', '/raw/with-custom']) {
        const form = await post(path, { body: new URLSearchParams({ name: 'Ada' }) });
        expect(form).toEqual({ status: 415, body: UNSUPPORTED });
      }
    });

    it('gives the bytes of the body that an action that is not JSON parses', async () => {
      const init = { headers: { 'content-type': 'text/plain' }, body: 'a=1' };
      expect(await post('/text/with-body', init)).toEqual({ status: 200, body: { ...bytesOf('a=1'), body: 'a=1' } });
    });

    it('answers a body that such an action does not parse with a 415, rather than with no bytes', async () => {
      const init = { method: 'POST', headers: { 'content-type': 'text/csv' }, body: 'a,b' };
      const response = await fetch(`${server.url}/text/with-body`, init);
      expect(response.status).toBe(415);
      expect(await response.text()).toBe('The media type of the request body is not supported.');
    });

    it('gives an empty Buffer without a body', async () => {
      expect(await post('/raw/with-body-param', {})).toEqual({ status: 200, body: { isBuffer: true, hex: '' } });
    });

    it('gives the exact bytes on Express, and those of the decoded text on Koa', async () => {
      const headers = { 'content-type': 'application/json' };
      // A byte order mark, and a byte that is no UTF-8, which no valid JSON has: Koa parses the text, and drops the
      // mark and replaces the byte, so that a signature over the bytes that the client sent does not match.
      const marked = Buffer.from('\ufeff{"name":"Ada"}');
      const mixed = Buffer.concat([Buffer.from('{"name":"'), Buffer.from([0xff]), Buffer.from('"}')]);
      const [seenMarked, seenMixed] =
        driver === 'express' ? [marked, mixed] : [Buffer.from('{"name":"Ada"}'), Buffer.from('{"name":"\ufffd"}')];

      expect(await post('/raw/with-body-param', { headers, body: new Uint8Array(marked) })).toEqual({
        status: 200,
        body: { ...bytesOf(seenMarked), name: 'Ada' },
      });
      expect(await post('/raw/with-body-param', { headers, body: new Uint8Array(mixed) })).toEqual({
        status: 200,
        body: { ...bytesOf(seenMixed), name: '\ufffd' },
      });
    });
  });
});

describe.each(drivers)('the options of @RawBody() on %s', (driver, create) => {
  @JsonController('/limited')
  class LimitedController {
    @Post('/server')
    server(@RawBody() raw: Buffer): unknown {
      return { length: raw.length };
    }

    @Post('/action')
    action(@RawBody({ options: jsonLimit(driver, '2kb') }) raw: Buffer): unknown {
      return { length: raw.length };
    }

    @Post('/with-body')
    withBody(@RawBody({ options: jsonLimit(driver, '2kb') }) raw: Buffer, @Body() body: object): unknown {
      return { length: raw.length, keys: Object.keys(body) };
    }
  }

  @Controller('/limited-text')
  class LimitedTextController {
    @Post('/')
    text(@RawBody() raw: Buffer): string {
      return JSON.stringify({ length: raw.length });
    }
  }

  const server = serve(() =>
    create({
      controllers: [LimitedController, LimitedTextController],
      development: false,
      // The options of the bodies that the action parses as text do not concern the raw ones.
      bodyParser:
        driver === 'express'
          ? { json: { limit: '1kb' }, text: { limit: '10b' } }
          : { jsonLimit: '1kb', textLimit: '10b', formLimit: '10b' },
    }),
  );

  async function send(path: string, body: string): Promise<{ status: number; body: unknown }> {
    const response = await fetch(`${server.url}${path}`, { method: 'POST', body });
    const text = await response.text();
    return { status: response.status, body: path === '/limited-text' && !response.ok ? text : JSON.parse(text) };
  }

  it('are over those of the server for JSON bodies, which hold for every other raw body', async () => {
    for (const path of ['/limited/server', '/limited-text']) {
      expect(await send(path, 'x'.repeat(1024))).toEqual({ status: 200, body: { length: 1024 } });
      expect((await send(path, 'x'.repeat(1025))).status).toBe(413);
    }
    expect(await send('/limited/action', 'x'.repeat(2048))).toEqual({ status: 200, body: { length: 2048 } });
    expect(await send('/limited/action', 'x'.repeat(2049))).toEqual({ status: 413, body: PAYLOAD_TOO_LARGE });
  });

  it('apply to the parsed body of the same action', async () => {
    const init = jsonRequest({ a: 'x'.repeat(1500) });
    const response = await fetch(`${server.url}/limited/with-body`, init);
    expect(await response.json()).toEqual({ length: 1508, keys: ['a'] });
  });
});

describe.each(drivers)('the rawBody of the request on %s', (driver, create) => {
  const seen: unknown[] = [];

  /** Records what the request of Node.js holds. */
  function record({ rawBody }: { rawBody?: unknown }): void {
    seen.push(Buffer.isBuffer(rawBody) ? rawBody.toString() : rawBody);
  }

  /** Accepts the requests whose body is signed, as the bytes tell before anything validates it. */
  function isSigned(action: Action): boolean {
    const request = (driver === 'express' ? action.request : (action.context as Context).req) as IncomingMessage;
    const { rawBody } = request as { rawBody?: unknown };
    return Buffer.isBuffer(rawBody) && request.headers['x-signature'] === signatureOf(rawBody);
  }

  const recording =
    driver === 'express'
      ? (request: Request, _response: ExpressResponse, next: NextFunction): void => {
          record(request as { rawBody?: unknown });
          next();
        }
      : async (context: Context, next: Next): Promise<void> => {
          record(context.req);
          await next();
        };

  @JsonController('/kept')
  @UseBefore(recording)
  class KeptController {
    @Post('/raw')
    raw(@RawBody() raw: Buffer): unknown {
      return raw.length;
    }

    @Post('/both')
    both(@RawBody() raw: Buffer, @Body() body: object): unknown {
      return [raw.length, body];
    }

    @Post('/body')
    body(@Body() body: object): unknown {
      return body;
    }

    @Post('/signed')
    @Authorized()
    signed(@RawBody() raw: Buffer, @Body() user: NewUser): unknown {
      return [raw.length, user.name];
    }
  }

  const server = serve(() => create({ controllers: [KeptController], authorizationChecker: isSigned }));

  it('holds the bytes for the middlewares of an action that reads them, and nothing for the others', async () => {
    seen.length = 0;
    for (const path of ['raw', 'both', 'body']) await fetch(`${server.url}/kept/${path}`, jsonRequest({ a: 1 }));
    expect(seen).toEqual(['{"a":1}', '{"a":1}', undefined]);
  });

  it('lets the authorization checker verify a signature, before the body is validated', async () => {
    async function post(body: string, signature: string): Promise<number> {
      const headers = { 'content-type': 'application/json', 'x-signature': signature };
      return (await fetch(`${server.url}/kept/signed`, { method: 'POST', headers, body })).status;
    }

    expect(await post('{"name":"Ada"}', signatureOf('{"name":"Ada"}'))).toBe(200);
    expect(await post('{"name": "Ada"}', signatureOf('{"name":"Ada"}'))).toBe(401);
    expect(await post('{"name":1}', signatureOf('{"name":1}'))).toBe(400);
    expect(await post('{"name":1}', 'forged')).toBe(401);
  });
});

describe.each(drivers)('the signature of a webhook on %s', (_driver, create) => {
  const received: string[] = [];

  class OrderEvent {
    @IsString()
    type: string;

    @IsInt()
    orderId: number;
  }

  @JsonController('/webhooks')
  class WebhookController {
    @Post('/orders')
    @OnUndefined(204)
    receive(
      @RawBody() raw: Buffer,
      @HeaderParam('x-signature', { required: true }) signature: string,
      @Body({ required: true }) event: OrderEvent,
    ): void {
      if (signature !== signatureOf(raw)) throw new UnauthorizedError();
      received.push(`${event.orderId}: ${event.type}`);
    }
  }

  const server = serve(() => create({ controllers: [WebhookController] }));

  it('covers the bytes as the client wrote them', async () => {
    async function post(body: string, signature: string): Promise<number> {
      const headers = { 'content-type': 'application/json', 'x-signature': signature };
      return (await fetch(`${server.url}/webhooks/orders`, { method: 'POST', headers, body })).status;
    }

    // Spaces, escapes and the order of the keys, which a body parsed and written again loses.
    const body = '{ "type": "pa\\u0069d",\n  "orderId": 7.0 }';
    expect(JSON.stringify(JSON.parse(body))).not.toBe(body);
    received.length = 0;
    expect(await post(body, signatureOf(body))).toBe(204);
    expect(await post(JSON.stringify(JSON.parse(body)), signatureOf(body))).toBe(401);
    expect(received).toEqual(['7: paid']);
  });
});

describe.each(driversBehindMiddleware)('@RawBody() behind something that read the body on %s', (_driver, create) => {
  const bytes = Buffer.from('{"name":"Ada"}');
  /** What the middleware leaves on the request of Node.js for the bytes that it read. */
  let keep: (body: Buffer) => { rawBody?: unknown; body: unknown };

  const server = serve(() =>
    create(
      async request => {
        Object.assign(request, keep(await readBytes(request)));
      },
      { controllers: [RawController], errorFormatter: showError },
    ),
  );

  async function post(path: string): Promise<{ status: number; body: unknown }> {
    const response = await fetch(`${server.url}${path}`, jsonRequest({ name: 'Ada' }));
    return { status: response.status, body: await response.json() };
  }

  it.each<[string, (body: Buffer) => unknown]>([
    ['a Buffer, as Cloud Functions leaves it', body => body],
    ['a part of other bytes', body => new Uint8Array(Buffer.concat([Buffer.from('a'), body])).subarray(1)],
    ['a text', body => body.toString()],
  ])('gives the rawBody that it left, %s', async (_label, kept) => {
    keep = body => ({ rawBody: kept(body), body: JSON.parse(body.toString()) as unknown });
    expect(await post('/raw')).toEqual({ status: 200, body: bytesOf(bytes) });
    expect(await post('/raw/required')).toEqual({ status: 200, body: bytesOf(bytes) });
    expect(await post('/raw/with-body')).toEqual({
      status: 200,
      body: { ...bytesOf(bytes), name: 'Ada', isUser: true },
    });
  });

  it('answers a 500 that says why, when it kept no bytes', async () => {
    keep = body => ({ body: JSON.parse(body.toString()) as unknown });
    const lost = (action: string): object => ({
      status: 500,
      body: {
        message:
          `RawController.${action}: @RawBody() cannot read the body: a middleware read it before the action, and left ` +
          'no bytes on the request. Register that middleware after the routes, or for other paths, or make it leave ' +
          'the bytes as `rawBody`.',
      },
    });
    expect(await post('/raw')).toEqual(lost('raw'));
    expect(await post('/raw/with-body')).toEqual(lost('withBody'));
  });
});

describe('@RawBody() behind the parsers of an application', () => {
  const text = '{"name":"Ada"}';

  describe('on Express', () => {
    const checked: string[] = [];
    /** The option of express.json() that the applications of 1.x kept the bytes with. */
    const verify = (request: IncomingMessage, _response: unknown, bytes: Buffer): void => {
      checked.push(bytes.toString());
      if (request.headers['x-refused'] !== undefined) throw new Error('refused');
    };

    const server = serve(() => createExpressServer({ controllers: [RawController], bodyParser: { json: { verify } } }));

    it('calls the verify option of the server too, for a raw body and for a parsed one', async () => {
      const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: text };
      for (const path of ['/raw', '/raw/with-body']) {
        checked.length = 0;
        const response = await fetch(`${server.url}${path}`, init);
        expect(await response.json()).toMatchObject(bytesOf(text));
        expect(checked).toEqual([text]);

        const refused = { ...init, headers: { ...init.headers, 'x-refused': '1' } };
        expect((await fetch(`${server.url}${path}`, refused)).status).toBe(403);
      }
    });
  });

  describe('on Express, where the parser of the application keeps the bytes', () => {
    const server = serve(() => {
      const app = express();
      app.use(express.json({ verify: (request, _response, bytes) => Object.assign(request, { rawBody: bytes }) }));
      return useExpressServer(app, { controllers: [RawController] });
    });

    it('gives them, next to the body that it parsed', async () => {
      const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: text };
      const response = await fetch(`${server.url}/raw/with-body`, init);
      expect(await response.json()).toEqual({ ...bytesOf(text), name: 'Ada', isUser: true });
    });
  });

  describe('on Koa', () => {
    const exact = Buffer.from('\ufeff{"name":"Ada"}');

    const server = serve(() => {
      const app = new Koa();
      app.use(async (context: Context, next: Next) => {
        // As a middleware that keeps the bytes itself does.
        if (context.get('x-exact') !== '') Object.assign(context.req, { rawBody: exact });
        await next();
      });
      app.use(bodyParser());
      return useKoaServer(app, { controllers: [RawController] });
    });

    function post(path: string, init: RequestInit): Promise<Response> {
      return fetch(`${server.url}${path}`, { method: 'POST', ...init });
    }

    it('gives the text that @koa/bodyparser kept', async () => {
      const init = { headers: { 'content-type': 'application/json' }, body: text };
      expect(await (await post('/raw', init)).json()).toEqual(bytesOf(text));
      expect(await (await post('/raw/with-body', init)).json()).toMatchObject({ ...bytesOf(text), name: 'Ada' });
    });

    it('prefers the bytes that something kept to that text', async () => {
      const init = { headers: { 'content-type': 'application/json', 'x-exact': '1' }, body: new Uint8Array(exact) };
      expect(await (await post('/raw', init)).json()).toEqual(bytesOf(exact));
    });

    it('reads the body of a media type that the parser left', async () => {
      const init = { headers: { 'content-type': 'text/csv' }, body: everyByte };
      expect(await (await post('/raw', init)).json()).toEqual(bytesOf(everyByte));
      expect(await (await post('/raw/request', init)).json()).toEqual({
        ...bytesOf(everyByte),
        body: bytesOf(everyByte),
        type: 'text/csv',
      });
    });
  });
});

describe('the signature of a form', () => {
  const form = 'payload=%7B%22id%22%3A5%7D&event=push';

  // As the guide does it, for the senders that sign forms.
  const verify = (request: IncomingMessage, _response: unknown, bytes: Buffer): void => {
    Object.assign(request, { rawBody: bytes });
  };

  @JsonController('/forms')
  class FormController {
    @Post('/alone')
    alone(@RawBody() raw: Buffer): unknown {
      return { ...told(raw), event: new URLSearchParams(raw.toString()).get('event') };
    }

    @Post('/parsed')
    @UseBefore(express.urlencoded({ extended: false, verify }))
    parsed(@RawBody() raw: Buffer, @Body() body: { event: string }): unknown {
      return { ...told(raw), event: body.event };
    }
  }

  const server = serve(() => createExpressServer({ controllers: [FormController] }));

  it.each(['/alone', '/parsed'])('covers its bytes on Express, for %s', async path => {
    const headers = { 'content-type': 'application/x-www-form-urlencoded' };
    const response = await fetch(`${server.url}/forms${path}`, { method: 'POST', headers, body: form });
    expect(await response.json()).toEqual({ ...bytesOf(form), event: 'push' });
  });
});

describe('the signature of a form on Koa', () => {
  @JsonController()
  class FormController {
    @Post('/')
    receive(
      @RawBody() raw: Buffer,
      @Body({ options: { enableTypes: ['json', 'form'] } }) body: { event: string },
    ): unknown {
      return { ...told(raw), event: body.event };
    }
  }

  const server = serve(() => createKoaServer({ controllers: [FormController] }));

  it('covers its bytes, next to the fields that the options of @Body() enable', async () => {
    const headers = { 'content-type': 'application/x-www-form-urlencoded' };
    const response = await fetch(server.url, { method: 'POST', headers, body: 'a=%31&event=push' });
    expect(await response.json()).toEqual({ ...bytesOf('a=%31&event=push'), event: 'push' });
  });
});

describe('the onError option of @koa/bodyparser', () => {
  const refused: unknown[] = [];
  const onError = (error: Error, context: Context): void => {
    refused.push(error.name);
    context.throw(422);
  };
  const server = serve(() =>
    createKoaServer({ controllers: [RawController], bodyParser: { jsonLimit: '1b', onError } }),
  );

  it('receives the errors of a raw body, as those of a parsed one', async () => {
    for (const path of ['/raw', '/raw/with-body']) {
      expect((await fetch(`${server.url}${path}`, jsonRequest({ name: 'Ada' }))).status).toBe(422);
    }
    expect(refused).toEqual(['PayloadTooLargeError', 'PayloadTooLargeError']);
  });
});

describe('the headers of a request whose raw body Koa refuses', () => {
  const types: unknown[] = [];
  const errorFormatter: ErrorFormatter = (_error, action, response) => {
    const { headers } = action.request as Context['request'];
    // A header without a value would make a proxy that copies them fail.
    types.push('content-type' in headers ? headers['content-type'] : 'none');
    return response;
  };

  const server = serve(() => createKoaServer({ controllers: [RawController], errorFormatter }));

  it('are those that the client sent', async () => {
    const body = 'x'.repeat(1024 * 1024 + 1);
    for (const headers of [{ 'content-type': 'text/csv' }, undefined]) {
      const init = { method: 'POST', headers, body: Buffer.from(body) };
      expect((await fetch(`${server.url}/raw`, init)).status).toBe(413);
    }
    expect(types).toEqual(['text/csv', 'none']);
  });
});

describe('@RawBody() on Koa behind the options of @koa/bodyparser', () => {
  const server = serve(() =>
    createKoaServer({
      controllers: [RawController],
      development: false,
      // Options for the parsed bodies: a raw one is read under any method, and never parsed.
      bodyParser: { parsedMethods: ['PATCH'], detectJSON: () => true, encoding: 'utf-16le' },
    }),
  );

  it('reads the bytes all the same', async () => {
    const response = await fetch(`${server.url}/raw`, { method: 'PUT', body: everyByte });
    expect(await response.json()).toEqual(bytesOf(everyByte));
  });
});

describe('@RawBody() on a server of Node.js that read the body, as Cloud Functions does', () => {
  /** Reads the body of each request before the Koa application receives it. */
  function platform(): Server {
    const app = createKoaServer({ controllers: [RawController] });
    const handle = app.callback();
    return createServer((request, response) => {
      void readBytes(request).then(body => {
        Object.assign(request, { rawBody: body, body: JSON.parse(body.toString()) as unknown });
        return handle(request, response);
      });
    });
  }

  const server = serve(platform);

  it('gives the bytes and the parsed body that it left', async () => {
    const response = await fetch(`${server.url}/raw/with-body`, jsonRequest({ name: 'Ada' }));
    expect(await response.json()).toEqual({ ...bytesOf('{"name":"Ada"}'), name: 'Ada', isUser: true });
  });
});
