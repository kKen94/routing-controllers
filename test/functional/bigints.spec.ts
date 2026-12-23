import { Type } from '@kken94/class-transformer';
import { ArrayMaxSize, IsBigInt, IsOptional, Max, Min } from '@kken94/class-validator';
import {
  Body,
  BodyParam,
  ContentType,
  Controller,
  CookieParam,
  Get,
  HeaderParam,
  HttpError,
  JsonController,
  Param,
  Post,
  QueryParam,
  QueryParams,
  Redirect,
  SessionParam,
  UseBefore,
  type ServerSentEvent,
} from '../../src';
import { createExpressServer } from '../../src/express';
import { ResponseSchema } from '../../src/openapi';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { classSchemasOf, documentOf, operationsById, responseOf } from '../utilities/openapi';
import { problem, SERVER_ERROR } from '../utilities/problems';
import { jsonRequest } from '../utilities/requests';

// A bigint travels as the text of its decimal digits, in both directions: JSON has none, and a number past 2^53 loses
// digits. The ids of these tests have 19 digits, which a number would round.

const ID = '9007199254740993123';
const id = BigInt(ID);

/**
 * How the document describes the text of a bigint, as class-validator describes `@IsBigInt()`.
 */
const SCHEMA = { type: 'string', pattern: '^[+-]?\\d+$' };

/**
 * What the last action received.
 */
let received: unknown;

class Page {
  @IsOptional()
  @IsBigInt()
  @Min(1n)
  after?: bigint;

  @IsOptional()
  @Type(() => BigInt)
  @IsBigInt({ each: true })
  ids?: bigint[];
}

class Transfer {
  @Type(() => BigInt)
  @IsBigInt()
  @Max(10n ** 19n, { context: { limit: 10n ** 19n } })
  account!: bigint;

  @IsOptional()
  @Type(() => BigInt)
  @ArrayMaxSize(3)
  @IsBigInt({ each: true })
  others?: bigint[];

  // The default breaks its rule: the value of the error is the bigint of the class, which the client did not send.
  @IsOptional()
  @Type(() => BigInt)
  @Min(1n)
  amount = 1n;
}

class BrokenDefault {
  @Min(1n)
  amount = 0n;
}

@JsonController('/read')
class ReadingController {
  @Get('/query')
  query(@QueryParam('id') value: bigint): string {
    received = value;
    return 'read';
  }

  @Get('/required')
  required(@QueryParam('id', { required: true }) value: bigint): string {
    received = value;
    return 'read';
  }

  @Get('/typed')
  typed(@QueryParam('id', { type: BigInt }) value: bigint | undefined): string {
    received = value;
    return 'read';
  }

  @Get('/list')
  list(@QueryParam('id', { type: BigInt, isArray: true }) value: bigint[]): string {
    received = value;
    return 'read';
  }

  @Get('/path/:id')
  path(@Param('id') value: bigint): string {
    received = value;
    return 'read';
  }

  @Get('/header')
  header(@HeaderParam('x-id') value: bigint): string {
    received = value;
    return 'read';
  }

  @Get('/cookie')
  cookie(@CookieParam('id') value: bigint): string {
    received = value;
    return 'read';
  }

  @Get('/page')
  page(@QueryParams() value: Page): string {
    received = value;
    return 'read';
  }

  @Post('/body-param')
  bodyParam(@BodyParam('id') value: bigint): string {
    received = value;
    return 'read';
  }

  @Post('/body-list')
  bodyList(@BodyParam('id', { type: BigInt }) value: bigint[]): string {
    received = value;
    return 'read';
  }

  @Post('/body')
  body(@Body() value: Transfer): string {
    received = value;
    return 'read';
  }

  @Post('/default')
  default(@Body() value: BrokenDefault): string {
    received = value;
    return 'read';
  }

  @Get('/session')
  @UseBefore((request: { session?: object }, response: { req?: { session?: object } }, next: () => unknown) => {
    // The context of Koa is the first argument there, and the next step the second.
    request.session = { id };
    return typeof response === 'function' ? (response as () => unknown)() : next();
  })
  session(@SessionParam('id') value: bigint): string {
    received = value;
    return 'read';
  }
}

class Account {
  @Type(() => BigInt)
  @IsBigInt()
  id = id;
}

/**
 * A row as node:sqlite gives it: an object without a prototype.
 */
function row(): object {
  return Object.assign(Object.create(null) as object, { id });
}

class DetailedError extends HttpError {
  toJSON(): object {
    return { status: 409, balance: id };
  }
}

@JsonController('/send')
class SendingController {
  @Get('/alone')
  @ResponseSchema(BigInt)
  alone(): bigint {
    return id;
  }

  @Get('/list')
  @ResponseSchema(BigInt, { isArray: true })
  list(): bigint[] {
    return [id, -1n];
  }

  @Get('/object')
  object(): object {
    return { id, nested: { ids: new Set([id]) } };
  }

  @Get('/row')
  row(): object {
    return row();
  }

  @Get('/instance')
  @ResponseSchema(Account)
  instance(): Account {
    return new Account();
  }

  @Get('/values')
  async *values(): AsyncGenerator<unknown> {
    yield await Promise.resolve(id);
    yield { id };
    yield new Account();
  }

  @Get('/lines')
  @ContentType('application/x-ndjson')
  async *lines(): AsyncGenerator<unknown> {
    yield* this.values();
  }

  @Get('/events')
  @ContentType('text/event-stream')
  async *events(): AsyncGenerator<ServerSentEvent> {
    yield await Promise.resolve({ id, data: { id } });
  }

  @Get('/redirect')
  @Redirect('/send/:id')
  redirect(): object {
    return { id };
  }

  @Get('/redirect-alone')
  @Redirect('/send/alone')
  redirectAlone(): bigint {
    return id;
  }

  @Get('/error')
  error(): never {
    throw new DetailedError(409, 'Conflict');
  }

  @Get('/untransformed', { transformResponse: false })
  untransformed(): object {
    return { id };
  }

  @Get('/circular', { transformResponse: false })
  circular(): object {
    const node: Record<string, unknown> = {};
    node.self = node;
    return node;
  }
}

@Controller('/text')
class TextController {
  @Get('/alone')
  alone(): bigint {
    return id;
  }
}

function invalid(name: string): object {
  return problem(
    400,
    'ParamNormalizationError',
    `Given parameter ${name} is invalid: its value cannot be parsed into bigint.`,
  );
}

const controllers = [ReadingController, SendingController, TextController];

describe.each(drivers)('a bigint on %s', (driver, create) => {
  const server = serve(() =>
    create({
      controllers,
      responseValidation: true,
      validation: { validationError: { target: true, constraintValues: true } },
    }),
  );

  beforeEach(() => {
    received = 'nothing';
  });

  async function read(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await fetch(`${server.url}/read/${path}`, init);
    const body: unknown = await response.json();
    return response.status === 200 ? received : body;
  }

  it('is read from the digits of a query, a path, a header and a cookie', async () => {
    expect(await read(`query?id=${ID}`)).toBe(id);
    expect(await read('query?id=-5')).toBe(-5n);
    expect(await read('query?id=%2B5')).toBe(5n);
    expect(await read(`required?id=${ID}`)).toBe(id);
    expect(await read(`typed?id=${ID}`)).toBe(id);
    expect(await read(`path/${ID}`)).toBe(id);
    expect(await read('header', { headers: { 'x-id': ID } })).toBe(id);
    expect(await read('cookie', { headers: { cookie: `id=${ID}` } })).toBe(id);
  });

  it('is undefined when an optional parameter is missing, and a 400 when a required one is', async () => {
    expect(await read('query')).toBeUndefined();
    expect(await read('required')).toMatchObject({ status: 400, name: 'ParamRequiredError' });
    expect(await read('required?id=')).toMatchObject({ status: 400, name: 'ParamRequiredError' });
  });

  it('is read in a list, and in a list of one', async () => {
    expect(await read(`list?id=${ID}&id=2`)).toEqual([id, 2n]);
    expect(await read(`list?id=${ID}`)).toEqual([id]);
    expect(await read('list?id=1&id=x')).toEqual(invalid('id'));
  });

  it.each(['', '%205%20', '0x1f', '1.0', '1e3', 'abc', '5n', '1&id=2'])('refuses the text %j', async text => {
    expect(await read(`query?id=${text}`)).toEqual(invalid('id'));
  });

  it('is read from the text or the safe integer of a JSON body, and from nothing else', async () => {
    const post = (value: unknown): Promise<unknown> => read('body-param', jsonRequest({ id: value }));
    expect(await post(ID)).toBe(id);
    expect(await post(5)).toBe(5n);
    for (const value of [Number(ID), 1.5, true, '', '1.0', [1], { $ne: null }]) {
      expect(await post(value)).toEqual(invalid('id'));
    }
    expect(await read('body-list', jsonRequest({ id: [ID, 5] }))).toEqual([id, 5n]);
    expect(await read('body-list', jsonRequest({ id: ID }))).toEqual([id]);
    expect(await read('body-list', jsonRequest({ id: [ID, null] }))).toEqual(invalid('id'));
  });

  it('is kept when the server itself has it, as in a session', async () => {
    expect(await read('session')).toBe(id);
  });

  it('is read for the properties of a class of query parameters', async () => {
    expect(await read(`page?after=${ID}&ids=${ID}&ids=2`)).toEqual(
      Object.assign(new Page(), { after: id, ids: [id, 2n] }),
    );
    expect(await read(`page?ids=${ID}`)).toEqual(Object.assign(new Page(), { ids: [id] }));
    expect(await read('page?after=1.0')).toEqual(invalid('after'));
  });

  it('is read for the properties of a body', async () => {
    const body = { account: ID, others: [ID, 5], amount: '7' };
    const transfer = Object.assign(new Transfer(), { account: id, others: [id, 5n], amount: 7n });
    expect(await read('body', jsonRequest(body))).toEqual(transfer);
    expect(await read('body', jsonRequest({ account: '1.0' }))).toMatchObject({
      status: 400,
      errors: [{ property: 'account', value: '1.0' }],
    });
  });

  it('is its text in the errors of a validation', async () => {
    expect(await read('page?after=-5')).toMatchObject({
      status: 400,
      errors: [{ property: 'after', value: '-5', target: { after: '-5' }, constraintValues: { min: ['1'] } }],
    });
    expect(await read('default', jsonRequest({}))).toMatchObject({
      status: 400,
      errors: [{ property: 'amount', value: '0' }],
    });
    expect(await read('body', jsonRequest({ account: `1${ID}` }))).toMatchObject({
      status: 400,
      errors: [{ property: 'account', value: `1${ID}`, contexts: { max: { limit: String(10n ** 19n) } } }],
    });
  });

  it('is its text in the body of an error of the application', async () => {
    const response = await fetch(`${server.url}/send/error`);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ status: 409, balance: ID });
  });

  it('is read from 100,000 digits without holding the server', async () => {
    const digits = '9'.repeat(99_000);
    const start = performance.now();
    expect(await read('body-param', jsonRequest({ id: digits }))).toBe(BigInt(digits));
    expect(await read('body-param', jsonRequest({ id: `${digits}x` }))).toEqual(invalid('id'));
    expect(await read('body', jsonRequest({ account: digits }))).toMatchObject({ status: 400 });
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it.each<[string, unknown]>([
    ['alone', ID],
    ['list', [ID, '-1']],
    ['object', { id: ID, nested: { ids: [ID] } }],
    ['row', { id: ID }],
    ['instance', { id: ID }],
    ['values', [ID, { id: ID }, { id: ID }]],
  ])('goes out as its text in the result of %s', async (path, body) => {
    const response = await fetch(`${server.url}/send/${path}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(body);
  });

  it('goes out as its text in NDJSON, in events and as the text of an action that is not JSON', async () => {
    const text = async (path: string): Promise<string> => (await fetch(`${server.url}${path}`)).text();
    expect(await text('/send/lines')).toBe(`"${ID}"\n{"id":"${ID}"}\n{"id":"${ID}"}\n`);
    expect(await text('/send/events')).toBe(`id: ${ID}\ndata: {"id":"${ID}"}\n\n`);
    expect(await text('/text/alone')).toBe(ID);
  });

  it('fills the template of a redirect, and is not its target', async () => {
    const locationOf = async (path: string): Promise<string | null> =>
      (await fetch(`${server.url}/send/${path}`, { redirect: 'manual' })).headers.get('location');
    expect(await locationOf('redirect')).toBe(`/send/${ID}`);
    expect(await locationOf('redirect-alone')).toBe('/send/alone');
  });

  it('is described by the document as the text that the server reads and sends', async () => {
    const document = await documentOf({ controllers });
    const operations = operationsById(document);
    const schemaOf = (operation: string): unknown => {
      const [parameter] = operations[operation]?.parameters ?? [];
      return parameter !== undefined && 'schema' in parameter ? parameter.schema : undefined;
    };
    for (const name of ['query', 'typed', 'path', 'header', 'cookie']) {
      expect(schemaOf(`ReadingController.${name}`)).toEqual(SCHEMA);
    }
    // @IsOptional() takes null too.
    expect(schemaOf('ReadingController.page')).toEqual({ ...SCHEMA, type: ['string', 'null'] });
    expect(schemaOf('ReadingController.list')).toEqual({ type: 'array', items: SCHEMA });
    const media = { 'application/json': { schema: SCHEMA } };
    expect(responseOf(operations['SendingController.alone'], '200').content).toEqual(media);
    expect(responseOf(operations['SendingController.list'], '200').content).toEqual({
      'application/json': { schema: { type: 'array', items: SCHEMA } },
    });
    expect(classSchemasOf(document)).toMatchObject({
      Account: { properties: { id: SCHEMA } },
      Transfer: { properties: { account: SCHEMA, others: { items: SCHEMA } } },
    });
    expect(() => JSON.stringify(document)).not.toThrow();
  });

  describe('without class-transformer', () => {
    const plain = serve(() => {
      const app = create({ controllers: [SendingController], classTransformer: false });
      // Koa prints the errors that it answers itself.
      return Object.assign(app, { silent: true });
    });
    const reading = serve(() =>
      create({ controllers: [ReadingController], classTransformer: false, validation: false }),
    );

    it('is still read, and a result that holds one is a 500', async () => {
      await fetch(`${reading.url}/read/query?id=${ID}`);
      expect(received).toBe(id);
      await fetch(`${reading.url}/read/page?after=${ID}`);
      expect(received).toEqual({ after: id });

      for (const path of ['alone', 'list', 'object', 'instance']) {
        const response = await fetch(`${plain.url}/send/${path}`);
        expect(response.status).toBe(500);
        // Koa writes the JSON once the action and its error handling are over, and answers in text.
        const text = await response.text();
        const answer: unknown = driver === 'express' ? JSON.parse(text) : text;
        expect(answer).toEqual(driver === 'express' ? SERVER_ERROR : 'Internal Server Error');
      }
    });

    it('is a 500 with transformResponse: false too, as is a result that refers to itself', async () => {
      expect((await fetch(`${plain.url}/send/untransformed`)).status).toBe(500);
      const response = await fetch(`${plain.url}/send/circular`);
      expect(response.status).toBe(500);
      expect(response.headers.get('content-type')).toContain(driver === 'express' ? 'problem+json' : 'text/plain');
    });
  });
});

describe('a bigint in the body of an error on express', () => {
  const server = serve(() => {
    const app = createExpressServer({ controllers: [SendingController] });
    app.set('json replacer', (_key: string, value: unknown) =>
      typeof value === 'bigint' ? `${String(value)}n` : value,
    );
    return app;
  });

  it("is what the 'json replacer' of the application makes of it", async () => {
    expect(await (await fetch(`${server.url}/send/error`)).json()).toEqual({ status: 409, balance: `${ID}n` });
  });
});
