import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { Exclude } from '@kken94/class-transformer';
import mustacheExpress from 'mustache-express';
import type { NextFunction, Request, Response as ExpressResponse } from 'express';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { HttpCode } from '../../src/decorators/http-code.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { OnUndefined } from '../../src/decorators/on-undefined.decorator';
import { Redirect } from '../../src/decorators/redirect.decorator';
import { Render } from '../../src/decorators/render.decorator';
import { Res } from '../../src/decorators/res.decorator';
import { UseInterceptor } from '../../src/decorators/use-interceptor.decorator';
import { NotFoundError } from '../../src/http-error/not-found-error';
import type { ErrorFormatter } from '../../src/index';
import { createExpressServer, getResponseBody } from '../../src/express';
import { keepResponseBody } from '../../src/express/utils/response-body.util';
import type { ExpressErrorMiddlewareInterface, ExpressMiddlewareInterface } from '../../src/express';
import { serve } from '../utilities/listen';
import { problem, SERVER_ERROR } from '../utilities/problems';
import { later } from '../utilities/requests';

const NOT_READ = Symbol('not read');

/** What a request showed to the steps that read the body of its response. */
interface Seen {
  after: unknown;
  finish: unknown;
}

/** An object that JSON cannot write. */
function cycle(): object {
  const value: Record<string, unknown> = {};
  value.self = value;
  return value;
}

describe('getResponseBody()', () => {
  let seen: Seen;
  let finished: Promise<void>;

  /** Reads the body in an after middleware. */
  @Middleware({ type: 'after' })
  class ReadingAfter implements ExpressMiddlewareInterface {
    use(_request: Request, response: ExpressResponse, next: NextFunction): void {
      seen.after = getResponseBody(response);
      next();
    }
  }

  /** Reads the body when the response has gone out, also for the errors, for which no after middleware runs. */
  @Middleware({ type: 'before' })
  class ReadingOnFinish implements ExpressMiddlewareInterface {
    use(_request: Request, response: ExpressResponse, next: NextFunction): void {
      finished = new Promise(resolve => {
        response.once('finish', () => {
          seen.finish = getResponseBody(response);
          resolve();
        });
      });
      next();
    }
  }

  /** Answers the errors of one path itself. */
  @Middleware({ type: 'after' })
  class OwnErrorHandler implements ExpressErrorMiddlewareInterface {
    error(error: unknown, request: Request, response: ExpressResponse, next: NextFunction): void {
      if (request.path === '/json/own-error') response.status(500).send('answered by the application');
      else next(error);
    }
  }

  beforeEach(() => {
    seen = { after: NOT_READ, finish: NOT_READ };
  });

  class User {
    name = 'Ada';

    @Exclude()
    password = 'secret';
  }

  const sent = { sent: true };

  @JsonController('/json')
  class ValueController {
    @Get('/object')
    @UseInterceptor((_action, result) => ({ data: result }))
    object(): User {
      return new User();
    }

    @Get('/same', { transformResponse: false })
    same(): object {
      return sent;
    }

    @Get('/text')
    text(): string {
      return 'a "quoted" text';
    }

    @Get('/null')
    null(): null {
      return null;
    }

    @Get('/undefined')
    @OnUndefined(204)
    undefined(): undefined {
      return undefined;
    }

    @Get('/buffer')
    buffer(): Buffer {
      return Buffer.from('bytes');
    }

    @Get('/typed-array')
    typedArray(): Uint8Array {
      return new TextEncoder().encode('bytes');
    }

    @Get('/stream')
    stream(): NodeJS.ReadableStream {
      return createReadStream(join(__dirname, '../resources/sample-text-file.txt'));
    }

    @Get('/async-iterable')
    async *asyncIterable(): AsyncGenerator<unknown> {
      yield await later({ id: 1 });
    }

    @Get('/redirect')
    @Redirect('/json/text')
    redirect(): string {
      return '/json/object';
    }

    @Get('/own')
    own(@Res() response: ExpressResponse): ExpressResponse {
      return response.json({ answered: 'by the action' });
    }

    @Get('/no-content')
    @HttpCode(204)
    noContent(): object {
      return { deleted: 1 };
    }

    @Get('/missing')
    missing(): never {
      throw new NotFoundError('There is no such value.');
    }

    @Get('/cycle', { transformResponse: false })
    cycle(): object {
      return cycle();
    }

    @Get('/own-error', { transformResponse: false })
    ownError(): object {
      return cycle();
    }

    @Get('/formatter-cycle')
    formatterCycle(): never {
      throw new Error('The formatter gives this error a body that JSON cannot write.');
    }
  }

  @Controller('/text')
  class TextController {
    @Get('/null')
    null(): null {
      return null;
    }

    @Get('/page')
    @Render('render-test-spec.html')
    page(): object {
      return { name: 'the page' };
    }

    @Get('/missing')
    missing(): never {
      throw new NotFoundError('There is no such text.');
    }
  }

  const formatted: ErrorFormatter = (error, _action, response) => {
    if (error instanceof Error && error.message.startsWith('The formatter')) return { ...response, body: cycle() };
    return response;
  };

  const server = serve(() => {
    const app = createExpressServer({
      controllers: [ValueController, TextController],
      middlewares: [ReadingOnFinish, ReadingAfter, OwnErrorHandler],
      errorFormatter: formatted,
    });
    app.engine('html', mustacheExpress());
    app.set('view engine', 'html');
    app.set('views', join(__dirname, '../resources'));
    app.get('/health', (_request: Request, response: ExpressResponse) => {
      response.json({ answered: 'by the application' });
    });
    return app;
  });

  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(`${server.url}${path}`, { redirect: 'manual', ...init });
    await response.arrayBuffer();
    await finished;
    return response;
  }

  // The value that the action returned, as the interceptors and class-transformer left it, before it became text.
  it.each<[string, unknown]>([
    ['/json/object', { data: { name: 'Ada' } }],
    ['/json/text', 'a "quoted" text'],
    ['/json/null', null],
    ['/text/null', null],
    ['/json/buffer', Buffer.from('bytes')],
    ['/json/typed-array', Buffer.from('bytes')],
    ['/text/page', expect.stringContaining('the page') as unknown],
  ])('gives the body that %s sent, before it became text', async (path, body) => {
    await request(path);
    expect(seen).toEqual({ after: body, finish: body });
  });

  // No action answers /health, and the action of /json/own answers through the response itself.
  it.each([
    ['/json/undefined', 204],
    ['/json/stream', 200],
    ['/json/async-iterable', 200],
    ['/json/redirect', 302],
    ['/json/own', 200],
    ['/health', 200],
  ])('is undefined for %s', async (path, status) => {
    expect((await request(path)).status).toBe(status);
    expect(seen).toEqual({ after: undefined, finish: undefined });
  });

  // No after middleware runs for an error, so a listener on the end of the response is the place to read its body.
  it.each<[string, unknown]>([
    ['/json/missing', problem(404, 'NotFoundError', 'There is no such value.')],
    ['/text/missing', 'There is no such text.'],
    ['/json/cycle', SERVER_ERROR],
    ['/json/formatter-cycle', SERVER_ERROR],
  ])('gives the body of the error of %s when the response finishes', async (path, body) => {
    await request(path);
    expect(seen).toEqual({ after: NOT_READ, finish: body });
  });

  it('gives no result that failed to go out, when the application answers the error', async () => {
    const response = await fetch(`${server.url}/json/own-error`);
    expect(await response.text()).toBe('answered by the application');
    await finished;
    expect(seen.finish).toBeUndefined();
  });

  it('gives the value itself, not a copy', async () => {
    await request('/json/same');
    expect(seen.after).toBe(sent);
  });

  it('gives the value that GET would have sent for a HEAD request, a 204 and a 304', async () => {
    const first = await request('/json/object');
    const etag = first.headers.get('etag') ?? '';
    const answers: [string, RequestInit, number, unknown][] = [
      ['/json/object', { method: 'HEAD' }, 200, { data: { name: 'Ada' } }],
      [
        '/json/object',
        { headers: { 'if-none-match': etag, 'cache-control': 'max-age=0' } },
        304,
        { data: { name: 'Ada' } },
      ],
      ['/json/no-content', {}, 204, { deleted: 1 }],
    ];
    for (const [path, init, status, body] of answers) {
      seen = { after: NOT_READ, finish: NOT_READ };
      expect((await request(path, init)).status).toBe(status);
      expect(seen).toEqual({ after: body, finish: body });
    }
  });
});

describe('the body kept on a response', () => {
  const KEY = Symbol.for('@kken94/routing-controllers.response-body.v2');
  let response: ExpressResponse;

  @Middleware({ type: 'after' })
  class KeepingResponse implements ExpressMiddlewareInterface {
    use(_request: Request, answered: ExpressResponse, next: NextFunction): void {
      response = answered;
      next();
    }
  }

  @JsonController('/kept')
  class KeptController {
    @Get('/')
    get(): object {
      return { kept: true };
    }
  }

  const server = serve(() => createExpressServer({ controllers: [KeptController], middlewares: [KeepingResponse] }));

  it('is the last one, when a step sends a body in place of another', async () => {
    await (await fetch(`${server.url}/kept`)).json();
    keepResponseBody(response, 'in its place');
    expect(getResponseBody(response)).toBe('in its place');
  });

  it('is read by another copy of the library, such as the other build', async () => {
    await (await fetch(`${server.url}/kept`)).json();
    let other: typeof getResponseBody | undefined;
    await jest.isolateModulesAsync(async () => {
      ({ getResponseBody: other } = await import('../../src/express'));
    });
    expect(other).not.toBe(getResponseBody);
    expect(other?.(response)).toEqual({ kept: true });
  });

  it('is under a symbol, out of what prints or copies the response', async () => {
    await (await fetch(`${server.url}/kept`)).json();
    expect(Object.getOwnPropertyDescriptor(response, KEY)).toMatchObject({ enumerable: false, value: { kept: true } });
    expect({ ...response }).not.toHaveProperty([KEY]);
  });
});
