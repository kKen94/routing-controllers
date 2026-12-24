import { Authorized } from '../../src/decorators/authorized.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { QueryParam } from '../../src/decorators/query-param.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import { BadRequestError } from '../../src/http-error/bad-request-error';
import { HttpError } from '../../src/http-error/http-error';
import { NotFoundError } from '../../src/http-error/not-found-error';
import type { AnyClass, ErrorFormatter, ProblemDetails, RoutingControllersOptions } from '../../src/index';
import { drivers } from '../utilities/drivers';
import { Listening, listen } from '../utilities/listen';
import { PROBLEM_JSON, problem, SERVER_ERROR } from '../utilities/problems';

// The responses of the default error handler: problem details of RFC 9457 as the JSON body, with only what is safe
// to send, a generic 500 for anything that is not an HttpError, details only with an explicit `development: true`,
// text errors that never become HTML, messages that never quote the request, and the errorFormatter that replaces
// errorOverridingMap.

/**
 * An error of a database driver, whose fields hold the query, its parameters and the connection settings (E4).
 */
class DatabaseError extends Error {
  query = 'SELECT * FROM users WHERE email = $1';
  parameters = ['alice@example.com'];
  config = { password: 'hunter2' };

  constructor() {
    super('connect ECONNREFUSED 10.1.2.3:5432');
  }
}

/**
 * An HttpError of the application, with fields meant for the server only.
 */
class AccountLockedError extends HttpError {
  accountId = '42';
  internalReason = 'fraud score 0.97';

  constructor() {
    super(423, 'The account is locked.');
  }
}

/**
 * An HttpError of the application that shapes its own body (E2).
 */
class UserNotFoundError extends NotFoundError {
  userId: string;

  constructor(userId: string) {
    super(`User ${userId} was not found.`);
    this.userId = userId;
  }

  toJSON(): unknown {
    return { code: 'USER_NOT_FOUND', userId: this.userId };
  }
}

class ThrowingJsonError extends BadRequestError {
  toJSON(): never {
    throw new Error('cannot describe itself');
  }
}

/**
 * An HttpError of the application that declares its own type of problem, and adds a member to its problem details.
 */
class OutOfStockError extends HttpError {
  readonly available: number;

  constructor(available: number) {
    super(409, `Only ${String(available)} items are left.`);
    this.available = available;
  }

  toJSON(): ProblemDetails {
    return {
      ...this.toProblemDetails(),
      type: 'https://example.com/problems/out-of-stock',
      title: 'Out of stock',
      available: this.available,
    };
  }
}

class ListJsonError extends BadRequestError {
  toJSON(): unknown {
    return ['first', 'second'];
  }
}

class NullJsonError extends BadRequestError {
  toJSON(): unknown {
    return null;
  }
}

class CyclicJsonError extends BadRequestError {
  toJSON(): unknown {
    const body: Record<string, unknown> = { secret: 'in a cycle' };
    body.self = body;
    return body;
  }
}

@JsonController('/errors')
class JsonErrorController {
  @Get('/database')
  database(): never {
    throw new DatabaseError();
  }

  @Get('/object')
  object(): never {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- what the application may throw
    throw { secret: 'internal', code: 42 };
  }

  @Get('/string')
  string(): Promise<never> {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- what the application may reject with
    return Promise.reject('secret string');
  }

  @Get('/locked')
  locked(): never {
    throw new AccountLockedError();
  }

  @Get('/user')
  user(): never {
    throw new UserNotFoundError('7');
  }

  @Get('/throwing-json')
  throwingJson(): never {
    throw new ThrowingJsonError('Bad input.');
  }

  @Get('/cyclic-json')
  cyclicJson(): never {
    throw new CyclicJsonError('Bad input.');
  }

  @Get('/out-of-stock')
  outOfStock(): never {
    throw new OutOfStockError(2);
  }

  @Get('/list-json')
  listJson(): never {
    throw new ListJsonError('A list.');
  }

  @Get('/null-json')
  nullJson(): never {
    throw new NullJsonError('Nothing.');
  }

  @Get('/number')
  number(@QueryParam('n') n: number): number {
    return n;
  }

  @Get('/required')
  required(@QueryParam('must', { required: true }) must: string): string {
    return must;
  }

  @Get('/authorized')
  @Authorized()
  authorized(): string {
    return 'secret';
  }
}

@Controller('/text-errors')
class TextErrorController {
  @Get('/number')
  number(@QueryParam('n') n: number): string {
    return String(n);
  }

  @Get('/json')
  json(@QueryParam('filter', { parse: true }) filter: unknown): string {
    return JSON.stringify(filter);
  }

  @Get('/database')
  database(): never {
    throw new DatabaseError();
  }

  @Get('/object')
  object(): never {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- what the application may throw
    throw { secret: 'internal', code: 42 };
  }

  @Get('/http')
  http(): never {
    throw new NotFoundError();
  }

  @Get('/teapot')
  teapot(): never {
    // A client error whose message is empty, with a status that has no reason phrase.
    throw Object.assign(new Error(''), { name: 'TeapotError', status: 418, expose: true });
  }

  @Get('/no-stack')
  noStack(): never {
    // An error without a stack, as some libraries build them.
    const error = new Error('built without a stack');
    delete error.stack;
    throw error;
  }
}

/**
 * The same action on each driver, after a middleware that types the response as HTML before the action fails.
 */
function typedController(middleware: (...args: never) => unknown): AnyClass {
  @JsonController('/typed')
  class TypedController {
    @Get('/')
    @UseBefore(middleware)
    typed(): never {
      throw new BadRequestError('<b>markup from the request</b>');
    }
  }
  return TypedController;
}

const TYPED_CONTROLLERS: Record<'express' | 'koa', AnyClass> = {
  express: typedController((_request: unknown, response: { type(type: string): void }, next: () => void) => {
    response.type('html');
    next();
  }),
  koa: typedController((context: { type: string }, next: () => Promise<void>) => {
    context.type = 'html';
    return next();
  }),
};

const XSS = '<img src=x onerror=alert(1)>';

describe.each(drivers)('error responses on %s', (driver, create) => {
  let server: Listening | undefined;

  async function start(options: RoutingControllersOptions = {}): Promise<void> {
    server = await listen(
      create({
        controllers: [JsonErrorController, TextErrorController, TYPED_CONTROLLERS[driver]],
        authorizationChecker: () => false,
        ...options,
      }),
    );
  }

  async function stop(): Promise<void> {
    await server?.close();
    server = undefined;
  }

  afterEach(stop);

  async function get(path: string): Promise<{ status: number; text: string; headers: Headers }> {
    const response = await fetch(`${server?.url ?? ''}${path}`);
    return { status: response.status, text: await response.text(), headers: response.headers };
  }

  async function getJson(path: string, type = PROBLEM_JSON): Promise<{ status: number; body: any; headers: Headers }> {
    const { status, text, headers } = await get(path);
    expect(headers.get('content-type')).toBe(type);
    return { status, body: JSON.parse(text), headers };
  }

  describe('without development mode', () => {
    beforeEach(() => start());

    it('answers an error that is not an HttpError with a generic 500 that leaks none of its fields (E4)', async () => {
      const json = await get('/errors/database');
      const text = await get('/text-errors/database');

      expect(json.status).toBe(500);
      expect(JSON.parse(json.text)).toEqual(SERVER_ERROR);
      expect(text.status).toBe(500);
      expect(text.text).toBe('Internal Server Error');
      for (const response of [json, text]) {
        expect(response.text).not.toMatch(/hunter2|ECONNREFUSED|SELECT|alice/);
      }
    });

    it('answers a thrown object or string with the generic 500, never with what was thrown (E4)', async () => {
      expect(await getJson('/errors/object')).toEqual(expect.objectContaining({ status: 500, body: SERVER_ERROR }));
      expect(await getJson('/errors/string')).toEqual(expect.objectContaining({ status: 500, body: SERVER_ERROR }));
      expect(await get('/text-errors/object')).toMatchObject({ status: 500, text: 'Internal Server Error' });
    });

    it('sends the problem details of an HttpError, its message as the detail, and not its other fields', async () => {
      const { status, body } = await getJson('/errors/locked');

      expect(status).toBe(423);
      expect(body).toEqual(problem(423, 'AccountLockedError', 'The account is locked.'));
    });

    it('sends what toJSON() returns for an HttpError that defines it (E2)', async () => {
      const { status, body } = await getJson('/errors/user');

      expect(status).toBe(404);
      expect(body).toEqual({ code: 'USER_NOT_FOUND', userId: '7' });
    });

    it('sends the members that a subclass adds to the problem details, and the type it declares', async () => {
      const { status, body } = await getJson('/errors/out-of-stock');

      expect(status).toBe(409);
      expect(body).toEqual({
        type: 'https://example.com/problems/out-of-stock',
        title: 'Out of stock',
        status: 409,
        detail: 'Only 2 items are left.',
        name: 'OutOfStockError',
        available: 2,
      });
    });

    it('sends the problem details when toJSON() throws, and a generic 500 when JSON cannot write it', async () => {
      expect(await getJson('/errors/throwing-json')).toEqual(
        expect.objectContaining({ status: 400, body: problem(400, 'BadRequestError', 'Bad input.') }),
      );
      const cyclic = await getJson('/errors/cyclic-json');
      expect(cyclic).toEqual(expect.objectContaining({ status: 500, body: SERVER_ERROR }));
    });

    it('sends a body of toJSON() that is no object as application/json', async () => {
      expect(await getJson('/errors/list-json', 'application/json; charset=utf-8')).toEqual(
        expect.objectContaining({ status: 400, body: ['first', 'second'] }),
      );
      expect(await getJson('/errors/null-json', 'application/json; charset=utf-8')).toEqual(
        expect.objectContaining({ status: 400, body: null }),
      );
    });

    it('answers text errors as text/plain with nosniff, without the raw input (E3)', async () => {
      const number = await get(`/text-errors/number?n=${encodeURIComponent(XSS)}`);
      const json = await get(`/text-errors/json?filter=${encodeURIComponent(XSS)}`);

      expect(number.status).toBe(400);
      expect(number.text).toBe('Given parameter n is invalid: its value cannot be parsed into number.');
      expect(json.status).toBe(400);
      expect(json.text).toBe('Given parameter filter is invalid: its value is not valid JSON.');
      for (const response of [number, json]) {
        expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
        expect(response.headers.get('x-content-type-options')).toBe('nosniff');
        expect(response.text).not.toContain('<img');
      }
    });

    it('answers a text HttpError without a message with its name', async () => {
      expect(await get('/text-errors/http')).toMatchObject({ status: 404, text: 'NotFoundError' });
    });

    it('answers a text client error with its name when it has no message and its status no reason phrase', async () => {
      expect(await get('/text-errors/teapot')).toMatchObject({ status: 418, text: 'TeapotError' });
    });

    it('marks JSON errors nosniff and no-store, and never quotes the value in them (E3)', async () => {
      const { status, body, headers } = await getJson(`/errors/number?n=${encodeURIComponent(XSS)}`);

      expect(status).toBe(400);
      expect(body).toEqual(
        problem(
          400,
          'ParamNormalizationError',
          'Given parameter n is invalid: its value cannot be parsed into number.',
        ),
      );
      expect(headers.get('x-content-type-options')).toBe('nosniff');
      expect(headers.get('cache-control')).toBe('no-store');
    });

    it('types JSON errors as JSON even after a middleware typed the response as HTML', async () => {
      const { status, body, headers } = await getJson('/typed');

      expect(status).toBe(400);
      expect(body).toEqual(problem(400, 'BadRequestError', '<b>markup from the request</b>'));
      expect(headers.get('x-content-type-options')).toBe('nosniff');
    });

    it('never echoes the URL, with its query string, in messages (#24)', async () => {
      const required = await getJson('/errors/required?token=secret-token');
      const authorized = await getJson('/errors/authorized?token=secret-token');

      expect(required.body).toEqual(problem(400, 'ParamRequiredError', 'Query parameter "must" is required.'));
      expect(authorized.status).toBe(401);
      expect(authorized.body).toEqual(problem(401, 'AuthorizationRequiredError', 'Authorization is required.'));
    });

    it('adds no stack to the responses', async () => {
      const json = await get('/errors/user');
      const text = await get('/text-errors/http');

      expect(json.text).not.toContain('    at ');
      expect(text.text).not.toContain('    at ');
    });
  });

  describe('development mode', () => {
    const nodeEnv = process.env.NODE_ENV;

    afterEach(() => {
      process.env.NODE_ENV = nodeEnv;
    });

    it('is off when the option is not set, whatever NODE_ENV says (#23)', async () => {
      delete process.env.NODE_ENV;
      await start();

      const json = await get('/errors/database');
      const text = await get('/text-errors/database');

      expect(JSON.parse(json.text)).toEqual(SERVER_ERROR);
      expect(text.text).toBe('Internal Server Error');
    });

    it('is off when NODE_ENV says development', async () => {
      process.env.NODE_ENV = 'development';
      await start();

      expect(JSON.parse((await get('/errors/database')).text)).toEqual(SERVER_ERROR);
    });

    it('adds the name, the message and the stack of errors with development: true, never their fields', async () => {
      await start({ development: true });

      const json = await getJson('/errors/database');
      const http = await getJson('/errors/locked');
      const text = await get('/text-errors/database');

      expect(json.status).toBe(500);
      expect(json.body).toEqual({
        ...problem(500, 'Error', 'connect ECONNREFUSED 10.1.2.3:5432'),
        stack: expect.stringMatching(/^Error: connect ECONNREFUSED 10\.1\.2\.3:5432\n {4}at /),
      });
      expect(http.body).toEqual({
        ...problem(423, 'AccountLockedError', 'The account is locked.'),
        stack: expect.stringMatching(/^AccountLockedError: The account is locked\.\n/),
      });
      expect(text.text).toMatch(/^Error: connect ECONNREFUSED 10\.1\.2\.3:5432\n {4}at /);
      expect(json.body.stack).not.toContain('hunter2');
      expect(JSON.stringify(http.body)).not.toContain('fraud');
    });

    it('writes the name and the message of an error without a stack in text', async () => {
      await start({ development: true });

      expect((await get('/text-errors/no-stack')).text).toBe('Error: built without a stack');
    });

    it('keeps the generic body for a thrown value that is not an error', async () => {
      await start({ development: true });

      expect(await getJson('/errors/object')).toEqual(expect.objectContaining({ status: 500, body: SERVER_ERROR }));
    });
  });

  describe('errorFormatter', () => {
    it('receives the error, the request and the default response, and its response is sent', async () => {
      const calls: unknown[][] = [];
      const errorFormatter: ErrorFormatter = (error, action, response) => {
        calls.push([error, (action.request as { url: string }).url, response]);
        return { status: response.status, body: { error: response.body, id: 'request-1' } };
      };
      await start({ errorFormatter });

      // Without a Content-Type of its own, the response of the formatter is the JSON of the action.
      const { status, body } = await getJson('/errors/locked', 'application/json; charset=utf-8');

      expect(status).toBe(423);
      expect(body).toEqual({ error: problem(423, 'AccountLockedError', 'The account is locked.'), id: 'request-1' });
      expect(calls).toHaveLength(1);
      expect(calls[0]?.[0]).toBeInstanceOf(AccountLockedError);
      expect(calls[0]?.[1]).toBe('/errors/locked');
      expect(calls[0]?.[2]).toEqual({
        status: 423,
        body: problem(423, 'AccountLockedError', 'The account is locked.'),
        headers: { 'Content-Type': 'application/problem+json' },
      });
    });

    it('can change the status, and answer a text action with JSON or with text', async () => {
      const defaults: unknown[] = [];
      await start({
        errorFormatter: (error, _action, response) => {
          defaults.push(response);
          return error instanceof DatabaseError
            ? { status: 503, body: { retry: true } }
            : { status: response.status, body: `Failed: ${typeof response.body === 'string' ? response.body : ''}` };
        },
      });

      const json = await getJson('/text-errors/database', 'application/json; charset=utf-8');
      const text = await get('/text-errors/http');

      expect(json).toEqual(expect.objectContaining({ status: 503, body: { retry: true } }));
      expect(text).toMatchObject({ status: 404, text: 'Failed: NotFoundError' });
      expect(text.headers.get('content-type')).toBe('text/plain; charset=utf-8');
      expect(defaults).toEqual([
        { status: 500, body: 'Internal Server Error', headers: {} },
        { status: 404, body: 'NotFoundError', headers: {} },
      ]);
    });

    it('is replaced by the default response when it throws or returns no valid response', async () => {
      const responses: unknown[] = [
        () => {
          throw new Error('formatter bug');
        },
        () => undefined,
        () => ({ status: 42, body: 'invalid status' }),
        // The status of a success or of a redirect would send the error as one.
        () => ({ status: 200, body: 'a success' }),
        () => ({ status: 302, body: 'a redirect' }),
        () => ({ status: 600, body: 'no error status' }),
        () => ({ status: 503, body: 'headers that are no object', headers: 'Retry-After: 5' }),
        () => ({ status: 503, body: 'headers in a list', headers: [['Retry-After', '5']] }),
      ];
      for (const formatter of responses) {
        await start({ errorFormatter: formatter as ErrorFormatter });

        expect(await getJson('/errors/locked')).toEqual(
          expect.objectContaining({ status: 423, body: problem(423, 'AccountLockedError', 'The account is locked.') }),
        );
        await stop();
      }
    });

    it('sends a generic 500 without its headers when JSON cannot write its body, and no body when it gives none', async () => {
      const cyclic: Record<string, unknown> = { reason: 'in a cycle' };
      cyclic.self = cyclic;
      await start({ errorFormatter: () => ({ status: 409, body: cyclic, headers: { 'X-Request-Id': 'request-1' } }) });
      const failed = await getJson('/errors/locked');
      expect(failed).toEqual(expect.objectContaining({ status: 500, body: SERVER_ERROR }));
      expect(failed.headers.get('x-request-id')).toBeNull();
      await stop();

      await start({ errorFormatter: () => ({ status: 409, body: undefined }) });
      const empty = await get('/errors/locked');
      expect(empty).toMatchObject({ status: 409, text: '' });
      expect(empty.headers.get('content-type')).toBe('application/json; charset=utf-8');
    });

    it('is replaced by the default response when it returns a promise, whose rejection is caught', async () => {
      // TypeScript rejects an async formatter, but JavaScript and casts can pass one, such as one that awaits a logger.
      // Jest fails the test if the rejection goes unhandled, as Node.js would stop the process.
      const formatters: unknown[] = [
        () => Promise.reject(new Error('the log shipper is down')),
        () => Promise.resolve({ status: 503, body: 'too late' }),
      ];
      for (const formatter of formatters) {
        await start({ errorFormatter: formatter as ErrorFormatter });

        expect(await getJson('/errors/locked')).toEqual(
          expect.objectContaining({ status: 423, body: problem(423, 'AccountLockedError', 'The account is locked.') }),
        );
        await new Promise(resolve => setImmediate(resolve));
        await stop();
      }
    });

    it('is not called with the default error handler off, when the application answers the errors', async () => {
      const errorFormatter = jest.fn<ReturnType<ErrorFormatter>, Parameters<ErrorFormatter>>();
      const app = create({
        controllers: [JsonErrorController],
        authorizationChecker: () => false,
        defaultErrorHandler: false,
        errorFormatter,
      });
      // Koa would log the error that the application leaves to it.
      (app as { silent?: boolean }).silent = true;
      server = await listen(app);

      const response = await get('/errors/locked');

      expect(response.status).toBe(500);
      expect(errorFormatter).not.toHaveBeenCalled();
    });

    it('stops the server at startup when it is not a function', () => {
      expect(() =>
        create({ controllers: [JsonErrorController], errorFormatter: 'json' as unknown as ErrorFormatter }),
      ).toThrow(new TypeError('The errorFormatter option must be a function.'));
    });
  });

  it.each([
    ['classToPlainTransformOptions', 'instanceToPlainOptions'],
    ['plainToClassTransformOptions', 'plainToInstanceOptions'],
    ['errorOverridingMap', 'errorFormatter'],
  ])('stops the server at startup when the removed option %s is set, naming %s', (option, replacement) => {
    expect(() => create({ controllers: [JsonErrorController], [option]: {} })).toThrow(
      new RegExp(`^The ${option} option no longer exists: use ${replacement}, `),
    );
  });
});
