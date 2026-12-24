import { once } from 'node:events';
import { connect, createServer } from 'node:http2';
import type { ClientHttp2Session, Http2Server } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { IsInt, IsOptional, IsString } from '@kken94/class-validator';
import Koa from 'koa';
import type { Context, Next } from 'koa';
import type { NextFunction, Request, Response as ExpressResponse } from 'express';
import { All } from '../../src/decorators/all.decorator';
import { Body } from '../../src/decorators/body.decorator';
import { BodyParam } from '../../src/decorators/body-param.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { createParamDecorator } from '../../src/decorators/create-param-decorator.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { RawBody } from '../../src/decorators/raw-body.decorator';
import { UploadedFile } from '../../src/decorators/uploaded-file.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import type { ErrorFormatter } from '../../src/index';
import { useKoaServer } from '../../src/koa';
import { drivers, driversBehindMiddleware, uploadDrivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { problem } from '../utilities/problems';
import { jsonRequest, postWithoutBytes, readBytes, sampleFile } from '../utilities/requests';
import { standardSchema } from '../utilities/schemas';

// `required: true` on @Body() asks that the request has a body, which its headers tell. An empty object or list that
// the client sent is one: the validation says what it lacks. Without the option, a missing body is an empty one, so that
// a validated body is never skipped.

const REQUIRED = { status: 400, body: problem(400, 'ParamRequiredError', 'Request body is required.') };

class NewUser {
  @IsString()
  name: string;

  @IsInt()
  age: number;
}

class Filter {
  @IsOptional()
  @IsString()
  text?: string;
}

/** Accepts the objects with a name, and names what it received in its issue. */
const named = standardSchema(value =>
  (value as { name?: unknown } | undefined)?.name === undefined
    ? { issues: [{ message: `no name in ${JSON.stringify(value)}`, path: ['name'] }] }
    : { value },
);

const Received = createParamDecorator({ body: true, value: (_action, body) => body });

@JsonController('/required')
class RequiredBodyController {
  @All('/untyped')
  untyped(@Body({ required: true }) body: unknown): unknown {
    return { body };
  }

  @All('/user')
  user(@Body({ required: true }) user: NewUser): unknown {
    return { isUser: user instanceof NewUser };
  }

  @All('/filter')
  filter(@Body({ required: true }) filter: Filter): unknown {
    return { isFilter: filter instanceof Filter };
  }

  @All('/users')
  users(@Body({ required: true, type: NewUser }) users: NewUser[]): unknown {
    return { count: users.length };
  }

  @All('/schema')
  schema(@Body({ required: true, schema: named }) body: unknown): unknown {
    return { body };
  }
}

@JsonController('/optional')
class OptionalBodyController {
  @All('/untyped')
  untyped(@Body() body: unknown): unknown {
    return { body };
  }

  @All('/list')
  list(@Body() body: unknown[]): unknown {
    return { body };
  }

  @All('/objects')
  objects(@Body({ type: Object }) body: object[]): unknown {
    return { body };
  }

  @All('/numbers')
  numbers(@Body({ type: Number }) body: number[]): unknown {
    return { body };
  }

  @All('/users')
  users(@Body({ type: NewUser }) body: NewUser[]): unknown {
    return { body };
  }

  @All('/text')
  text(@Body() body: string): unknown {
    return { body };
  }

  @All('/number')
  number(@Body() body: number): unknown {
    return { type: typeof body };
  }

  @All('/bytes')
  bytes(@Body() body: Buffer): unknown {
    return { type: typeof body };
  }

  @All('/user')
  user(@Body() user: NewUser): unknown {
    return { isUser: user instanceof NewUser };
  }

  @All('/filter')
  filter(@Body() filter: Filter): unknown {
    return { isFilter: filter instanceof Filter };
  }

  @All('/schema')
  schema(@Body({ schema: named }) body: unknown): unknown {
    return { body };
  }

  @All('/param')
  param(@BodyParam('name') name: string): unknown {
    return { name: name ?? 'none' };
  }

  @All('/custom')
  custom(@Received body: unknown): unknown {
    return { body };
  }
}

// The type keeps a text, which Object would parse as JSON.
@Controller('/text')
class TextBodyController {
  @Post('/required')
  required(@Body({ required: true, type: String }) body: unknown): string {
    return JSON.stringify({ body });
  }

  @Post('/optional')
  optional(@Body({ type: String }) body: unknown): string {
    return JSON.stringify({ body });
  }
}

interface Answer {
  status: number;
  body: unknown;
}

/** The 400 of a value that lacks the fields of `NewUser`. */
function invalidUser(at: string[]): unknown {
  return expect.objectContaining({
    name: 'ParamValidationError',
    errors: at.map(property => expect.objectContaining({ property }) as unknown),
  });
}

async function answerOf(url: string, init: RequestInit): Promise<Answer> {
  const response = await fetch(url, init);
  return { status: response.status, body: await response.json() };
}

describe.each(drivers)('a required body on %s', (_driver, create) => {
  const server = serve(() =>
    create({ controllers: [RequiredBodyController, OptionalBodyController, TextBodyController] }),
  );

  function answer(path: string, init: RequestInit): Promise<Answer> {
    return answerOf(`${server.url}${path}`, init);
  }

  it.each(['untyped', 'user', 'filter', 'users', 'schema'])(
    'is missing without a body, whatever its type: %s',
    async type => {
      // fetch sends a POST without a body with `Content-Length: 0`, and a GET without the header.
      expect(await answer(`/required/${type}`, { method: 'POST' })).toEqual(REQUIRED);
      expect(await answer(`/required/${type}`, { method: 'GET' })).toEqual(REQUIRED);
    },
  );

  it('is not missing when it is an empty object or list, which reach the action or its validation', async () => {
    expect(await answer('/required/untyped', jsonRequest({}))).toEqual({ status: 200, body: { body: {} } });
    expect(await answer('/required/untyped', jsonRequest([]))).toEqual({ status: 200, body: { body: [] } });
    expect(await answer('/required/filter', jsonRequest({}))).toEqual({ status: 200, body: { isFilter: true } });
    expect(await answer('/required/users', jsonRequest([]))).toEqual({ status: 200, body: { count: 0 } });

    const user = await answer('/required/user', jsonRequest({}));
    expect(user).toEqual({ status: 400, body: invalidUser(['name', 'age']) });
    expect(user.body).toHaveProperty('detail', 'Request body is invalid: name (isString), age (isInt)');
    expect(await answer('/required/schema', jsonRequest({}))).toMatchObject({
      status: 400,
      body: { name: 'ParamSchemaError', errors: [{ path: ['name'], message: 'no name in {}' }] },
    });
  });

  it('is not missing when it is sent in chunks without a byte, as the headers tell', async () => {
    const untyped = await postWithoutBytes(`${server.url}/required/untyped`);
    expect([untyped.status, await untyped.json()]).toEqual([200, { body: {} }]);
    const user = await postWithoutBytes(`${server.url}/required/user`);
    expect([user.status, await user.json()]).toEqual([400, invalidUser(['name', 'age'])]);
  });

  it('is missing to an action that is not JSON when its parser does not take the media type', async () => {
    const init = { method: 'POST', headers: { 'content-type': 'text/csv' }, body: 'a,b' };
    const response = await fetch(`${server.url}/text/required`, init);
    expect([response.status, await response.text()]).toEqual([400, 'Request body is required.']);
    expect(await answer('/text/optional', init)).toEqual({ status: 200, body: { body: '' } });
  });

  it('is an empty object, list or text for the validation and the action when it is missing and optional', async () => {
    for (const init of [{ method: 'POST' }, { method: 'GET' }]) {
      expect(await answer('/optional/untyped', init)).toEqual({ status: 200, body: { body: {} } });
      // Not a list of one, whose item nobody sent.
      for (const list of ['list', 'objects', 'numbers', 'users']) {
        expect(await answer(`/optional/${list}`, init)).toEqual({ status: 200, body: { body: [] } });
      }
      expect(await answer('/optional/text', init)).toEqual({ status: 200, body: { body: '' } });
      // Nothing is an empty number, or an empty value of a type that only the application knows.
      expect(await answer('/optional/number', init)).toEqual({ status: 200, body: { type: 'undefined' } });
      expect(await answer('/optional/bytes', init)).toEqual({ status: 200, body: { type: 'undefined' } });
      expect(await answer('/optional/filter', init)).toEqual({ status: 200, body: { isFilter: true } });
      expect(await answer('/optional/custom', init)).toEqual({ status: 200, body: { body: {} } });
      expect(await answer('/optional/param', init)).toEqual({ status: 200, body: { name: 'none' } });
      expect(await answer('/optional/user', init)).toEqual({ status: 400, body: invalidUser(['name', 'age']) });
      expect(await answer('/optional/schema', init)).toMatchObject({
        status: 400,
        body: { errors: [{ message: 'no name in {}' }] },
      });
    }
  });
});

describe.each(drivers)('a body of another type than its parameter on %s', (_driver, create) => {
  const server = serve(() => create({ controllers: [OptionalBodyController], development: false }));

  it.each<[string, unknown]>([
    ['text', { $ne: null }],
    ['text', ['a']],
    ['number', { a: 1 }],
    ['numbers', { a: 1 }],
    ['numbers', [1, { a: 1 }]],
    ['numbers', [1, null]],
    ['list', { a: 1 }],
  ])('is a 400, as any other value: %s %j', async (type, body) => {
    expect(await answerOf(`${server.url}/optional/${type}`, jsonRequest(body))).toMatchObject({
      status: 400,
      body: { name: 'ParamNormalizationError' },
    });
  });

  it.each<[string, unknown, unknown]>([
    ['numbers', [1, '2'], [1, 2]],
    ['list', [1, { a: 1 }], [1, { a: 1 }]],
    ['objects', [{ a: 1 }], [{ a: 1 }]],
    ['objects', { a: 1 }, [{ a: 1 }]],
  ])('has the types of a list, or is its only item: %s %j', async (type, body, received) => {
    expect(await answerOf(`${server.url}/optional/${type}`, jsonRequest(body))).toEqual({
      status: 200,
      body: { body: received },
    });
  });
});

describe.each(drivers)('a body that is null, or an empty text, on %s', (driver, create) => {
  @Controller('/text')
  class ParsedTextController {
    @Post('/')
    text(@Body({ required: true, type: String }) body: string): string {
      return body;
    }
  }

  const server = serve(() =>
    create({
      controllers: [RequiredBodyController, OptionalBodyController, ParsedTextController],
      // The parsers take neither by default: Express reads JSON objects and lists, and Koa no text.
      bodyParser:
        driver === 'express'
          ? { json: { strict: false } }
          : { jsonStrict: false, enableTypes: ['json', 'form', 'text'] },
    }),
  );

  it('is missing', async () => {
    expect(await answerOf(`${server.url}/required/untyped`, jsonRequest(null))).toEqual(REQUIRED);
    const none = await answerOf(`${server.url}/optional/untyped`, jsonRequest(null));
    expect(none).toEqual({ status: 200, body: { body: {} } });

    const text = await postWithoutBytes(`${server.url}/text`, 'text/plain');
    expect([text.status, await text.text()]).toEqual([400, 'Request body is required.']);
  });
});

describe.each(drivers)('a body that the defaults of the server require on %s', (_driver, create) => {
  const server = serve(() =>
    create({ controllers: [OptionalBodyController], defaults: { paramOptions: { required: true } } }),
  );

  it('may be an empty object or list, and may not be missing', async () => {
    const url = `${server.url}/optional/untyped`;
    expect(await answerOf(url, jsonRequest({}))).toEqual({ status: 200, body: { body: {} } });
    expect(await answerOf(url, jsonRequest([]))).toEqual({ status: 200, body: { body: [] } });
    expect(await answerOf(url, { method: 'POST' })).toEqual(REQUIRED);
  });
});

describe.each(uploadDrivers)('a required body next to an upload on %s', (_driver, create) => {
  @JsonController('/profile')
  class ProfileController {
    @Post('/')
    save(@Body({ required: true }) user: NewUser, @UploadedFile('photo') photo: { originalname: string }): unknown {
      return [user, photo.originalname];
    }
  }

  const server = serve(() => create({ controllers: [ProfileController] }));

  it('is not missing in a form that has files only', async () => {
    const form = new FormData();
    form.append('photo', sampleFile(), 'photo.txt');
    expect(await answerOf(`${server.url}/profile`, { method: 'POST', body: form })).toEqual({
      status: 400,
      body: invalidUser(['name', 'age']),
    });
    expect(await answerOf(`${server.url}/profile`, { method: 'POST' })).toEqual(REQUIRED);
  });
});

describe.each(drivers)('a required body that a middleware sets on %s', (driver, create) => {
  function setBody(value: string): unknown {
    return value === '' ? {} : JSON.parse(value);
  }

  const middleware =
    driver === 'express'
      ? (request: Request, _response: ExpressResponse, next: NextFunction): void => {
          request.body = setBody(request.get('x-body') ?? '');
          next();
        }
      : async (context: Context, next: Next): Promise<void> => {
          context.request.body = setBody(context.get('x-body'));
          await next();
        };

  @JsonController('/set')
  @UseBefore(middleware)
  class SetBodyController {
    @Post('/')
    set(@Body({ required: true }) body: unknown): unknown {
      return { body };
    }
  }

  const server = serve(() => create({ controllers: [SetBodyController] }));

  it('is taken for a request without a body, and an empty object, as the parsers leave, is none', async () => {
    const url = `${server.url}/set`;
    const headers = { 'x-body': '{"name":"Ada"}' };
    expect(await answerOf(url, { method: 'POST', headers })).toEqual({ status: 200, body: { body: { name: 'Ada' } } });
    expect(await answerOf(url, { method: 'POST' })).toEqual(REQUIRED);
  });
});

describe.each(driversBehindMiddleware)('a body that something read before the action on %s', (_driver, create) => {
  /** What it leaves on the request of Node.js, where a platform such as Cloud Functions leaves the parsed body. */
  let kept: (text: string) => object;

  const errorFormatter: ErrorFormatter = (error, _action, response) => ({
    ...response,
    body: { message: (error as Error).message },
  });

  const server = serve(() =>
    create(
      async request => {
        Object.assign(request, kept((await readBytes(request)).toString()));
      },
      { controllers: [RequiredBodyController, OptionalBodyController], errorFormatter },
    ),
  );

  function answer(path: string, init: RequestInit): Promise<Answer> {
    return answerOf(`${server.url}${path}`, init);
  }

  it('is taken as it was left, with the status of the action', async () => {
    kept = text => ({ body: JSON.parse(text) as unknown });
    const ada = { name: 'Ada', age: 36 };
    expect(await answer('/required/untyped', jsonRequest(ada))).toEqual({ status: 200, body: { body: ada } });
    expect(await answer('/required/user', jsonRequest(ada))).toEqual({ status: 200, body: { isUser: true } });
    expect(await answer('/optional/param', jsonRequest(ada))).toEqual({ status: 200, body: { name: 'Ada' } });
    expect(await answer('/optional/custom', jsonRequest(ada))).toEqual({ status: 200, body: { body: ada } });
    expect(await answer('/required/untyped', jsonRequest({}))).toEqual({ status: 200, body: { body: {} } });
  });

  it.each([
    ['/required/untyped', 'RequiredBodyController.untyped: @Body()'],
    ['/optional/untyped', 'OptionalBodyController.untyped: @Body()'],
    ['/optional/param', "OptionalBodyController.param: @BodyParam('name')"],
    ['/optional/custom', 'OptionalBodyController.custom: A decorator made by createParamDecorator()'],
  ])('is a 500 that says why when it was kept nowhere, on %s', async (path, decorator) => {
    kept = () => ({});
    expect(await answer(path, jsonRequest({ name: 'Ada' }))).toEqual({
      status: 500,
      body: {
        message:
          `${decorator} cannot read the body: a middleware read it before the action, and left no parsed body ` +
          'on the request. Register that middleware after the routes, or for other paths, or make it leave the ' +
          'parsed body as `body`.',
      },
    });
  });

  it('is still missing when the request carries none', async () => {
    kept = () => ({});
    expect(await answer('/required/untyped', { method: 'POST' })).toEqual({
      status: 400,
      body: { message: 'Request body is required.' },
    });
    expect(await answer('/optional/untyped', { method: 'POST' })).toEqual({ status: 200, body: { body: {} } });
  });
});

describe('the body of a request to Koa over HTTP/2, which has no Transfer-Encoding', () => {
  let server: Http2Server;
  let session: ClientHttp2Session;
  /** Whether a middleware reads the body before the routes, and keeps nothing. */
  let readsBody = false;

  @JsonController('/raw')
  class RawController {
    @Post('/')
    raw(@RawBody() raw: Buffer): unknown {
      return { bytes: raw.length };
    }
  }

  beforeAll(async () => {
    const app = new Koa();
    app.use(async (context, next) => {
      if (readsBody) await readBytes(context.req);
      await next();
    });
    useKoaServer(app, { controllers: [RequiredBodyController, OptionalBodyController, RawController] });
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

  beforeEach(() => {
    readsBody = false;
  });

  /** Sends a body without its length, as the client of Node.js does. */
  async function send(path: string, body: string | undefined, type = 'application/json'): Promise<Answer> {
    const headers = { ':path': path, ':method': 'POST', 'content-type': type };
    const request = session.request(headers, { endStream: body === undefined });
    if (body !== undefined) request.end(body);
    const [{ ':status': status }] = (await once(request, 'response')) as [{ ':status': number }];
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    return { status, body: JSON.parse(Buffer.concat(chunks).toString()) as unknown };
  }

  it('is a body, though nothing in the headers tells it', async () => {
    expect((await send('/required/user', '{}')).body).toMatchObject({ name: 'ParamValidationError' });
    expect((await send('/optional/untyped', 'name=Ada', 'application/x-www-form-urlencoded')).status).toBe(415);
    expect(await send('/raw', 'abc', 'text/plain')).toEqual({ status: 200, body: { bytes: 3 } });
    readsBody = true;
    expect((await send('/raw', 'abc', 'text/plain')).status).toBe(500);
  });

  it('is missing when the stream ends with the headers', async () => {
    expect(await send('/required/untyped', undefined)).toEqual(REQUIRED);
    readsBody = true;
    expect(await send('/raw', undefined)).toEqual({ status: 200, body: { bytes: 0 } });
  });
});
