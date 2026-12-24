import type { Context } from 'koa';
import { Authorized } from '../../src/decorators/authorized.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Header } from '../../src/decorators/header.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import { HttpError } from '../../src/http-error/http-error';
import { MethodNotAllowedError } from '../../src/http-error/method-not-allowed-error';
import { UnauthorizedError } from '../../src/http-error/unauthorized-error';
import type { ErrorFormatter, ErrorResponse, RoutingControllersOptions } from '../../src/index';
import { createKoaServer } from '../../src/koa';
import { drivers } from '../utilities/drivers';
import type { ServerFactory } from '../utilities/drivers';
import { listen, serve } from '../utilities/listen';
import { PROBLEM_JSON, problem } from '../utilities/problems';

// The headers of the error responses: those that an HttpError declares with its `headers` option, such as the
// WWW-Authenticate of a 401, the Allow of a 405 and the Retry-After of a 503; the WWW-Authenticate, Allow and
// Retry-After of a client error of another library whose message is for the client; the challenge of the
// authorizationChallenge option; and those of an errorFormatter. None of them can frame the message, nor lift the
// no-store and nosniff of every error response.

/**
 * An error of http-errors, as Koa's context.throw() makes it, with headers for the client and others that it must not
 * get.
 */
function exposedWithHeaders(): Error {
  return Object.assign(new Error('The token expired.'), {
    name: 'UnauthorizedError',
    status: 401,
    expose: true,
    headers: {
      'WWW-Authenticate': 'Bearer error="invalid_token"',
      Allow: 'GET',
      'Retry-After': '30',
      'Set-Cookie': 'session=x',
      'X-Debug': 'internal',
    },
  });
}

@JsonController('/headers')
class HeaderController {
  @Get('/challenge')
  challenge(): never {
    throw new UnauthorizedError('Sign in first.', { headers: { 'WWW-Authenticate': 'Bearer realm="api"' } });
  }

  @Get('/retry')
  retry(): never {
    throw new HttpError(503, 'Down for maintenance.', { headers: { 'Retry-After': '120' } });
  }

  @Get('/allow')
  allow(): never {
    throw new MethodNotAllowedError('Use GET.', { headers: { Allow: 'GET, HEAD' } });
  }

  @Get('/excluded')
  excluded(): never {
    throw new HttpError(400, 'Excluded headers.', {
      headers: {
        'Set-Cookie': 'session=stolen',
        'Content-Type': 'text/html',
        'Content-Length': '1',
        'Transfer-Encoding': 'chunked',
        Connection: 'close',
        'Keep-Alive': 'timeout=1000',
        'Proxy-Connection': 'close',
        TE: 'trailers',
        Trailer: 'X-Late',
        Upgrade: 'websocket',
        'Proxy-Authenticate': 'Basic',
        'X-Kept': 'yes',
      },
    });
  }

  @Get('/invalid')
  invalid(): never {
    throw new HttpError(400, 'Invalid headers.', {
      headers: {
        'X-Injected': 'a\r\nSet-Cookie: session=stolen',
        'Bad Name': 'value',
        'X-Empty': '',
        'X-Number': 5 as unknown as string,
        'X-Object': {} as unknown as string,
        'X-Valid': 'valid',
      },
    });
  }

  @Get('/caching')
  @Header('Cache-Control', 'public, max-age=60')
  caching(): never {
    throw new HttpError(404, 'Gone.', {
      headers: { 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'none' },
    });
  }

  // The result cannot be written as JSON once the headers of the action are set.
  @Get('/unwritable', { transformResponse: false })
  @Header('X-Answer', '42')
  @Header('Content-Language', 'en')
  unwritable(): unknown {
    const answer: Record<string, unknown> = {};
    answer.itself = answer;
    return answer;
  }

  @Get('/exposed')
  exposed(): never {
    throw exposedWithHeaders();
  }

  @Get('/unexposed')
  unexposed(): never {
    throw Object.assign(new Error('jwt expired'), { status: 401, headers: { 'WWW-Authenticate': 'Basic' } });
  }

  @Get('/exposed-fault')
  exposedFault(): never {
    throw Object.assign(new Error('Try later.'), { status: 503, expose: true, headers: { 'Retry-After': '30' } });
  }

  @Get('/before')
  @UseBefore((...args: unknown[]) => {
    // A middleware before the action, whose error describes the request, as express-jwt does: it is not exposed.
    const next = args.at(-1) as (error?: unknown) => unknown;
    const error = Object.assign(new Error('jwt expired'), { status: 401, headers: { 'WWW-Authenticate': 'Basic' } });
    if (args.length === 2) throw error;
    return next(error);
  })
  before(): string {
    return 'never';
  }

  @Get('/authorized')
  @Authorized()
  authorized(): string {
    return 'never';
  }

  @Get('/forbidden')
  forbidden(): never {
    throw new HttpError(403, 'Not yours.');
  }
}

@Controller('/text-headers')
class TextHeaderController {
  @Get('/challenge')
  challenge(): never {
    throw new UnauthorizedError('Sign in first.', { headers: { 'WWW-Authenticate': 'Basic realm="site"' } });
  }
}

const options: RoutingControllersOptions = {
  controllers: [HeaderController, TextHeaderController],
  authorizationChecker: () => false,
};

describe.each(drivers)('the headers of error responses on %s', (_driver, create: ServerFactory) => {
  const server = serve(() => create(options));

  function get(path: string): Promise<Response> {
    return fetch(`${server.url}${path}`);
  }

  it('sends the headers of an HttpError, in JSON and in text', async () => {
    const challenge = await get('/headers/challenge');
    expect(challenge.status).toBe(401);
    expect(challenge.headers.get('www-authenticate')).toBe('Bearer realm="api"');
    expect(await challenge.json()).toEqual(problem(401, 'UnauthorizedError', 'Sign in first.'));
    const text = await get('/text-headers/challenge');
    expect(text.headers.get('www-authenticate')).toBe('Basic realm="site"');
    expect(await text.text()).toBe('Sign in first.');
    expect((await get('/headers/retry')).headers.get('retry-after')).toBe('120');
    expect((await get('/headers/allow')).headers.get('allow')).toBe('GET, HEAD');
  });

  it('leaves out the headers that an error cannot send, and keeps the others', async () => {
    const response = await get('/headers/excluded');
    expect(response.status).toBe(400);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
    expect(response.headers.get('connection')).not.toBe('close');
    expect(response.headers.get('keep-alive')).not.toBe('timeout=1000');
    for (const name of ['proxy-connection', 'te', 'trailer', 'upgrade']) expect(response.headers.get(name)).toBeNull();
    expect(response.headers.get('proxy-authenticate')).toBeNull();
    expect(response.headers.get('x-kept')).toBe('yes');
    // The body is whole: neither Content-Length nor Transfer-Encoding came from the error.
    expect(await response.json()).toEqual(problem(400, 'HttpError', 'Excluded headers.'));
  });

  it('leaves out the headers that are no valid header, and still answers', async () => {
    const response = await get('/headers/invalid');
    expect(response.status).toBe(400);
    expect(response.headers.get('x-injected')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('x-empty')).toBeNull();
    expect(response.headers.get('x-object')).toBeNull();
    expect(response.headers.get('x-number')).toBe('5');
    expect(response.headers.get('x-valid')).toBe('valid');
    expect(await response.json()).toEqual(problem(400, 'HttpError', 'Invalid headers.'));
  });

  it('keeps no-store and nosniff, whatever the action and the error say', async () => {
    const response = await get('/headers/caching');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('drops the headers of the action, which describe the answer that it could not give', async () => {
    const { status, headers } = await get('/headers/unwritable');
    expect([status, headers.get('x-answer'), headers.get('content-language')]).toEqual([500, null, null]);
  });

  it('sends only the WWW-Authenticate, Allow and Retry-After of a client error whose message is for the client', async () => {
    const exposed = await get('/headers/exposed');
    expect(exposed.status).toBe(401);
    expect(exposed.headers.get('www-authenticate')).toBe('Bearer error="invalid_token"');
    expect(exposed.headers.get('allow')).toBe('GET');
    expect(exposed.headers.get('retry-after')).toBe('30');
    expect(exposed.headers.get('set-cookie')).toBeNull();
    expect(exposed.headers.get('x-debug')).toBeNull();
    const before = await get('/headers/before');
    expect(before.status).toBe(401);
    expect(before.headers.get('www-authenticate')).toBeNull();
    const unexposed = await get('/headers/unexposed');
    expect(unexposed.status).toBe(500);
    expect(unexposed.headers.get('www-authenticate')).toBeNull();
    const fault = await get('/headers/exposed-fault');
    expect(fault.status).toBe(500);
    expect(fault.headers.get('retry-after')).toBeNull();
  });

  it('gives the headers to the errorFormatter, and sends those of its response but the ones that frame it', async () => {
    const responses: unknown[] = [];
    const errorFormatter: ErrorFormatter = (_error, _action, response) => {
      responses.push(response);
      return {
        ...response,
        headers: {
          ...response.headers,
          'Set-Cookie': 'tracking=1',
          'Content-Length': '1',
          'Transfer-Encoding': 'gzip',
          'X-Request-Id': 'request-1',
        },
      };
    };
    const formatted = await listen(create({ ...options, errorFormatter }));
    try {
      const response = await fetch(`${formatted.url}/headers/challenge`);
      expect(responses).toEqual([
        {
          status: 401,
          body: problem(401, 'UnauthorizedError', 'Sign in first.'),
          headers: { 'Content-Type': 'application/problem+json', 'WWW-Authenticate': 'Bearer realm="api"' },
        },
      ]);
      expect(response.headers.get('www-authenticate')).toBe('Bearer realm="api"');
      expect(response.headers.get('set-cookie')).toBe('tracking=1');
      expect(response.headers.get('x-request-id')).toBe('request-1');
      expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
      expect(await response.json()).toEqual(problem(401, 'UnauthorizedError', 'Sign in first.'));
    } finally {
      await formatted.close();
    }
  });

  it('sends the body of an errorFormatter in the media type of its Content-Type', async () => {
    const errorFormatter: ErrorFormatter = (_error, action, response): ErrorResponse => {
      const path = (action.request as { url: string }).url;
      if (path.includes('challenge')) {
        // The body goes out in UTF-8, and the last part is no parameter: Express would fail on it.
        const contentType = 'text/csv; header=present; charset=latin1; é=1';
        return { status: response.status, body: 'code,message\n401,Sign in', headers: { 'content-type': contentType } };
      }
      if (path.includes('retry')) {
        return {
          status: 503,
          body: { errors: [{ status: '503' }] },
          headers: { 'Content-Type': 'application/vnd.api+json' },
        };
      }
      return { status: response.status, body: { odd: true }, headers: { 'Content-Type': 'not a media type' } };
    };
    const formatted = await listen(create({ ...options, errorFormatter }));
    try {
      const csv = await fetch(`${formatted.url}/headers/challenge`);
      expect([csv.headers.get('content-type'), await csv.text()]).toEqual([
        'text/csv; header=present; charset=utf-8',
        'code,message\n401,Sign in',
      ]);
      const vendor = await fetch(`${formatted.url}/headers/retry`);
      expect(vendor.headers.get('content-type')).toMatch(/^application\/vnd\.api\+json/);
      expect(await vendor.json()).toEqual({ errors: [{ status: '503' }] });
      const odd = await fetch(`${formatted.url}/headers/allow`);
      expect([odd.headers.get('content-type'), await odd.json()]).toEqual([
        'application/json; charset=utf-8',
        { odd: true },
      ]);
    } finally {
      await formatted.close();
    }
  });
});

describe.each(drivers)('the authorizationChallenge option on %s', (_driver, create: ServerFactory) => {
  const server = serve(() => create({ ...options, authorizationChallenge: 'Bearer realm="api"' }));

  it('adds a WWW-Authenticate to the 401 responses without one', async () => {
    const response = await fetch(`${server.url}/headers/authorized`);
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe('Bearer realm="api"');
    expect(await response.json()).toEqual(problem(401, 'AuthorizationRequiredError', 'Authorization is required.'));
    expect((await fetch(`${server.url}/headers/before`)).headers.get('www-authenticate')).toBe('Bearer realm="api"');
  });

  it('keeps the challenge of an error that has one, and leaves the other statuses alone', async () => {
    const own = await fetch(`${server.url}/headers/exposed`);
    expect(own.headers.get('www-authenticate')).toBe('Bearer error="invalid_token"');
    const forbidden = await fetch(`${server.url}/headers/forbidden`);
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get('www-authenticate')).toBeNull();
  });

  it.each([[''], ['Bearer\nrealm="api"'], [42]])('stops the server at startup for %p', value => {
    expect(() => create({ ...options, authorizationChallenge: value as string })).toThrow(
      new TypeError(
        'The authorizationChallenge option takes the value of a WWW-Authenticate header, such as \'Bearer realm="api"\'.',
      ),
    );
  });
});

describe('a challenge of context.throw() on Koa', () => {
  @JsonController('/koa-throw')
  class ThrowingController {
    @Get('/')
    @UseBefore((context: Context) => {
      context.throw(401, 'The token expired.', { headers: { 'WWW-Authenticate': 'Basic realm="koa"' } });
    })
    get(): string {
      return 'never';
    }
  }

  const server = serve(() => createKoaServer({ controllers: [ThrowingController] }));

  it('is sent with the error', async () => {
    const response = await fetch(`${server.url}/koa-throw`);
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe('Basic realm="koa"');
    expect(await response.json()).toEqual(problem(401, 'UnauthorizedError', 'The token expired.'));
  });
});
