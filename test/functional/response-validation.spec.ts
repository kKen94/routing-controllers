import { Readable } from 'node:stream';
import { Exclude, Expose, snakeCaseNaming, Transform, Type } from '@kken94/class-transformer';
import {
  IsDefined,
  IsEmail,
  IsInt,
  IsNullable,
  IsString,
  MinDate,
  ValidateNested,
  ValidateObject,
} from '@kken94/class-validator';
import Koa from 'koa';
import { Body } from '../../src/decorators/body.decorator';
import { ContentType } from '../../src/decorators/content-type.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Header } from '../../src/decorators/header.decorator';
import { HttpCode } from '../../src/decorators/http-code.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { Redirect } from '../../src/decorators/redirect.decorator';
import { Res } from '../../src/decorators/res.decorator';
import { ResponseClassTransformOptions } from '../../src/decorators/response-class-transform-options.decorator';
import { ResponseValidationError } from '../../src/error/response-validation-error';
import { NotFoundError } from '../../src/http-error/not-found-error';
import type { ErrorFormatter, RoutingControllersOptions } from '../../src/index';
import { OpenAPI, ResponseSchema } from '../../src/openapi';
import { drivers } from '../utilities/drivers';
import type { ServerFactory } from '../utilities/drivers';
import { listen, serve } from '../utilities/listen';
import { classSchemasOf, documentOf } from '../utilities/openapi';
import { problem, SERVER_ERROR } from '../utilities/problems';
import { jsonRequest, later } from '../utilities/requests';

// #745: the responseValidation option validates the results of the actions against their @ResponseSchema().

class UserDto {
  @IsInt()
  id: number;

  @IsEmail()
  email: string;
}

class TeamDto {
  @IsString()
  team: string;
}

class ProblemDto {
  @IsString()
  detail: string;
}

/**
 * An entity whose instance the action returns: class-transformer turns it into the plain object that goes out, which
 * is what is validated.
 */
class UserEntity {
  id: number;
  email: string;
  password?: string;

  constructor(id: number, email: string, password?: string) {
    this.id = id;
    this.email = email;
    this.password = password;
  }
}

@JsonController('/validated')
@ResponseSchema(TeamDto, { statusCode: 403 })
class ValidatedController {
  @Get('/valid')
  @ResponseSchema(UserDto)
  valid(): unknown {
    return new UserEntity(1, 'ada@example.com');
  }

  @Get('/invalid')
  @ResponseSchema(UserDto)
  invalid(): unknown {
    return { id: 1, email: 'not an email' };
  }

  @Get('/list')
  @ResponseSchema(UserDto, { isArray: true })
  list(): unknown {
    return [
      { id: 1, email: 'ada@example.com' },
      { id: 'two', email: 'grace@example.com' },
    ];
  }

  @Get('/not-a-list')
  @ResponseSchema(UserDto, { isArray: true })
  notAList(): unknown {
    return { id: 1, email: 'ada@example.com' };
  }

  @Get('/not-an-object')
  @ResponseSchema(UserDto)
  notAnObject(): unknown {
    return 'ada@example.com';
  }

  @Get('/created')
  @HttpCode(201)
  @ResponseSchema(UserDto)
  created(): unknown {
    return { id: 'one', email: 'ada@example.com' };
  }

  @Get('/other-status')
  @ResponseSchema(ProblemDto, { statusCode: 404 })
  otherStatus(): unknown {
    return { anything: true };
  }

  @Get('/range')
  @ResponseSchema(UserDto, { statusCode: '2XX' })
  range(): unknown {
    return { id: 1 };
  }

  @Get('/default')
  @OpenAPI({ summary: 'Get a user' })
  @ResponseSchema(ProblemDto, { statusCode: 404 })
  @ResponseSchema(UserDto, { statusCode: 'default' })
  byDefault(): unknown {
    return { id: 1 };
  }

  @Get('/one-of')
  @ResponseSchema(UserDto)
  @ResponseSchema(TeamDto)
  oneOf(): unknown {
    return { team: 'engines' };
  }

  @Get('/one-of-invalid')
  @ResponseSchema(UserDto)
  @ResponseSchema(TeamDto)
  oneOfInvalid(): unknown {
    return { id: 'one' };
  }

  @Get('/vendor-json')
  @ResponseSchema(UserDto, { contentType: 'application/vnd.api+json' })
  vendorJson(): unknown {
    return { id: 'one', email: 'ada@example.com' };
  }

  @Get('/redirected')
  @Redirect('/users/:owner')
  @ResponseSchema(UserDto)
  redirected(): unknown {
    return { owner: 'ada' };
  }

  @Get('/null')
  @ResponseSchema(UserDto)
  none(): unknown {
    return null;
  }

  @Get('/undefined')
  @ResponseSchema(UserDto)
  missing(): void {
    // no user
  }

  @Get('/binary')
  @ResponseSchema(UserDto)
  binary(): Buffer {
    return Buffer.from('{"id":"one"}');
  }

  @Get('/stream')
  @ResponseSchema(UserDto)
  stream(): Readable {
    return Readable.from(['{"id":"one"}']);
  }

  @Get('/values')
  @ResponseSchema(UserDto, { isArray: true })
  async *values(): AsyncGenerator<unknown> {
    yield new UserEntity(1, 'ada@example.com');
    yield await later(new UserEntity(2, 'grace@example.com'));
  }

  @Get('/first-value')
  @ResponseSchema(UserDto, { isArray: true })
  async *firstValue(): AsyncGenerator<unknown> {
    yield await later({ id: 'one', email: 'ada@example.com' });
  }

  @Get('/later-value')
  @ResponseSchema(UserDto, { isArray: true })
  async *laterValue(): AsyncGenerator<unknown> {
    yield* this.values();
    yield { id: 'three', email: 'mary@example.com' };
  }

  // The values are a list, which this schema does not say.
  @Get('/values-of-one')
  @ResponseSchema(UserDto)
  valuesOfOne(): AsyncIterable<unknown> {
    return this.values();
  }

  @Get('/lines')
  @ContentType('application/x-ndjson')
  @ResponseSchema(UserDto)
  lines(): AsyncIterable<unknown> {
    return this.firstValue();
  }

  // The lines are no JSON, though the action is a JSON action, and its schema that of a JSON response.
  @Get('/lines-by-the-response')
  @ResponseSchema(UserDto)
  linesByTheResponse(@Res() response: { set: (name: string, value: string) => unknown }): AsyncIterable<unknown> {
    response.set('Content-Type', 'application/x-ndjson');
    return this.firstValue();
  }

  @Get('/events')
  @ContentType('text/event-stream')
  @ResponseSchema(UserDto)
  async *events(): AsyncGenerator<unknown> {
    for await (const data of this.firstValue()) yield { data };
  }

  @Get('/named')
  @ResponseSchema('User')
  @ResponseSchema(String, { statusCode: 200 })
  named(): unknown {
    return { whatever: true };
  }

  @Get('/text-media')
  @ResponseSchema(UserDto, { contentType: 'text/csv' })
  textMedia(): unknown {
    return { id: 'csv' };
  }

  @Get('/extra')
  @ResponseSchema(UserDto)
  extra(): unknown {
    return new UserEntity(1, 'ada@example.com', 'secret');
  }
}

@Controller('/text-validated')
class TextController {
  @Get('/')
  @ResponseSchema(UserDto)
  get(): string {
    return 'plain text';
  }

  @Get('/json-header')
  @Header('content-type', 'application/json')
  @ResponseSchema(UserDto)
  jsonHeader(): unknown {
    return { id: 'one', email: 'ada@example.com' };
  }
}

const controllers = [ValidatedController, TextController];

describe.each(drivers)('response validation on %s', (_driver, create: ServerFactory) => {
  describe('when it is off, as by default', () => {
    const server = serve(() => create({ controllers }));

    it('sends the results as they are', async () => {
      const response = await fetch(`${server.url}/validated/invalid`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ id: 1, email: 'not an email' });
      const values = await fetch(`${server.url}/validated/first-value`);
      expect(await values.json()).toEqual([{ id: 'one', email: 'ada@example.com' }]);
    });
  });

  describe('when it is on', () => {
    const formatted: unknown[] = [];
    const errorFormatter: ErrorFormatter = (error, _action, response) => {
      formatted.push(error);
      return response;
    };
    /** The errors of a response under way: Express gives them to onLateError, and Koa emits them on its application. */
    const late: unknown[] = [];
    const options: RoutingControllersOptions = {
      controllers,
      responseValidation: true,
      errorFormatter,
      onLateError: error => late.push(error),
    };
    const server = serve(() => {
      const app = create(options);
      if (app instanceof Koa) app.on('error', (error: unknown) => late.push(error));
      return app;
    });

    beforeEach(() => {
      formatted.length = 0;
      late.length = 0;
    });

    async function failure(path: string): Promise<ResponseValidationError> {
      const response = await fetch(`${server.url}${path}`);
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual(SERVER_ERROR);
      expect(formatted).toHaveLength(1);
      expect(formatted[0]).toBeInstanceOf(ResponseValidationError);
      return formatted[0] as ResponseValidationError;
    }

    it('sends a result that matches its class, as class-transformer makes it', async () => {
      const response = await fetch(`${server.url}/validated/valid`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ id: 1, email: 'ada@example.com' });
    });

    it('answers a result that does not match it with the generic 500, and gives the error to the formatter', async () => {
      const error = await failure('/validated/invalid');
      expect(error.message).toBe(
        'The result of ValidatedController.invalid does not match its @ResponseSchema(): email (isEmail)',
      );
      expect(error.errors.map(item => item.property)).toEqual(['email']);
    });

    it('validates each item of an array, and refuses a value that is no array', async () => {
      expect((await failure('/validated/list')).message).toBe(
        'The result of ValidatedController.list does not match its @ResponseSchema(): [1].id (isInt)',
      );
      formatted.length = 0;
      const notAList = await failure('/validated/not-a-list');
      expect(notAList.message).toBe(
        'The result of ValidatedController.notAList does not match its @ResponseSchema(): isArray',
      );
      expect(notAList.errors).toMatchObject([{ constraints: { isArray: 'the result must be an array' } }]);
    });

    it('refuses a value that is no object', async () => {
      expect((await failure('/validated/not-an-object')).message).toBe(
        'The result of ValidatedController.notAnObject does not match its @ResponseSchema(): ' +
          'the value must be an object, not a string',
      );
    });

    it('validates with the schemas of the status of the success, from @HttpCode() or 200', async () => {
      expect((await failure('/validated/created')).message).toContain('id (isInt)');
      formatted.length = 0;
      const otherStatus = await fetch(`${server.url}/validated/other-status`);
      expect(otherStatus.status).toBe(200);
      expect(formatted).toEqual([]);
    });

    it('takes the range of the status when no schema has the code itself, and default when none has either', async () => {
      expect((await failure('/validated/range')).message).toContain('email (isEmail)');
      formatted.length = 0;
      expect((await failure('/validated/default')).message).toContain('email (isEmail)');
    });

    it('sends a result that matches any of the classes of its status', async () => {
      const response = await fetch(`${server.url}/validated/one-of`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ team: 'engines' });
    });

    it('gives the errors of the first class when the result matches none of them', async () => {
      expect((await failure('/validated/one-of-invalid')).message).toBe(
        'The result of ValidatedController.oneOfInvalid does not match its @ResponseSchema(): id (isInt), email (isEmail)',
      );
    });

    it('validates the media types with the +json suffix, and the JSON that a header names', async () => {
      expect((await failure('/validated/vendor-json')).message).toContain('id (isInt)');
      formatted.length = 0;
      expect((await failure('/text-validated/json-header')).message).toContain('id (isInt)');
    });

    it('gives null and undefined their statuses, as without the validation', async () => {
      expect((await fetch(`${server.url}/validated/null`)).status).toBe(204);
      expect((await fetch(`${server.url}/validated/undefined`)).status).toBe(404);
      expect(formatted).toEqual([expect.any(NotFoundError)]);
    });

    it('sends redirects, binary data and streams as they are', async () => {
      const redirect = await fetch(`${server.url}/validated/redirected`, { redirect: 'manual' });
      expect([redirect.status, redirect.headers.get('location')]).toEqual([302, '/users/ada']);
      expect(await (await fetch(`${server.url}/validated/binary`)).text()).toBe('{"id":"one"}');
      expect(await (await fetch(`${server.url}/validated/stream`)).text()).toBe('{"id":"one"}');
      expect(formatted).toEqual([]);
    });

    it('validates each value of an async iterable as an item of the list that goes out', async () => {
      expect(await (await fetch(`${server.url}/validated/values`)).json()).toEqual([
        { id: 1, email: 'ada@example.com' },
        { id: 2, email: 'grace@example.com' },
      ]);
      expect((await failure('/validated/first-value')).message).toBe(
        'The result of ValidatedController.firstValue does not match its @ResponseSchema(): [0].id (isInt)',
      );
      formatted.length = 0;
      expect((await failure('/validated/values-of-one')).message).toBe(
        'The result of ValidatedController.valuesOfOne does not match its @ResponseSchema(): ' +
          'the value must be an object, not an array',
      );
    });

    it('cuts the response at a later value that does not match, and names its position', async () => {
      const response = await fetch(`${server.url}/validated/later-value`);
      expect(response.status).toBe(200);
      await expect(response.text()).rejects.toThrow('terminated');
      expect((late[0] as Error).message).toBe(
        'The result of ValidatedController.laterValue does not match its @ResponseSchema(): [2].id (isInt)',
      );
      expect(formatted).toEqual([]);
    });

    it('sends the lines of NDJSON and the server-sent events as they are', async () => {
      const text = '{"id":"one","email":"ada@example.com"}';
      expect(await (await fetch(`${server.url}/validated/lines`)).text()).toBe(`${text}\n`);
      expect(await (await fetch(`${server.url}/validated/lines-by-the-response`)).text()).toBe(`${text}\n`);
      expect(await (await fetch(`${server.url}/validated/events`)).text()).toBe(`data: ${text}\n\n`);
    });

    it('skips the schemas without a class, the media types that are not JSON and the text actions', async () => {
      for (const path of ['/validated/named', '/validated/text-media', '/text-validated']) {
        expect((await fetch(`${server.url}${path}`)).status).toBe(200);
      }
      expect(formatted).toEqual([]);
    });

    it('lets the properties that the class does not declare through, with the default options', async () => {
      const response = await fetch(`${server.url}/validated/extra`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ id: 1, email: 'ada@example.com', password: 'secret' });
    });
  });

  describe('with the options of class-validator', () => {
    const formatted: unknown[] = [];
    const server = serve(() =>
      create({
        controllers,
        responseValidation: { whitelist: true, forbidNonWhitelisted: true },
        errorFormatter: (error, _action, response) => {
          formatted.push(error);
          return response;
        },
      }),
    );

    it('refuses the properties that the class does not declare, and sends nothing of them', async () => {
      const response = await fetch(`${server.url}/validated/extra`);
      expect(response.status).toBe(500);
      expect(await response.text()).not.toContain('secret');
      expect((formatted[0] as Error).message).toBe(
        'The result of ValidatedController.extra does not match its @ResponseSchema(): password (whitelistValidation)',
      );
    });
  });

  describe('in development mode', () => {
    const server = serve(() => create({ controllers, responseValidation: true, development: true }));

    it('shows the name and the message of the error', async () => {
      const response = await fetch(`${server.url}/validated/invalid`);
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        ...problem(
          500,
          'ResponseValidationError',
          'The result of ValidatedController.invalid does not match its @ResponseSchema(): email (isEmail)',
        ),
        stack: expect.stringContaining('ResponseValidationError') as unknown,
      });
    });
  });
});

// The decorators of class-transformer may say one thing of what comes in and another of what goes out: the validation of
// a response reads what went out by the names, the exclusions and the groups that made it.

class AccountDto {
  // The server sets it, and reads none from a client.
  @Exclude({ toClassOnly: true })
  @IsInt()
  id: number;

  // It comes in, and never goes out.
  @Exclude({ toPlainOnly: true })
  @IsString()
  password: string;

  @Expose({ name: 'shownName', toPlainOnly: true })
  @IsString()
  displayName: string;

  @Expose({ path: ['address', 'zip'], toPlainOnly: true })
  @IsString()
  zipCode: string;

  @Expose({ groups: ['admin'] })
  @IsString()
  adminNote: string;

  @Exclude({ toPlainOnly: true, if: ({ obj }) => obj.displayName === 'hidden' })
  @IsEmail()
  mail: string;

  @IsNullable()
  @IsString()
  nickname: string | null;
}

class TitledDto {
  @IsString()
  title: string;
}

class DatesDto {
  @Type(() => Date)
  @MinDate(new Date('2026-01-01'), { each: true })
  days: Set<Date>;

  @Type(() => Date)
  @MinDate(new Date('2026-01-01'))
  day: Date;
}

const account = {
  id: 1,
  password: 'secret',
  displayName: 'Ada',
  zipCode: '00100',
  adminNote: 'a note',
  mail: 'ada@example.com',
  nickname: null,
};

function accountOf(properties: Record<string, unknown> = {}): AccountDto {
  return Object.assign(new AccountDto(), { ...account, ...properties });
}

@JsonController('/accounts')
class AccountController {
  @Get('/')
  @ResponseSchema(AccountDto)
  get(): AccountDto {
    return accountOf();
  }

  @Get('/hidden')
  @ResponseSchema(AccountDto)
  hidden(): AccountDto {
    return accountOf({ displayName: 'hidden' });
  }

  @Get('/wrong')
  @ResponseSchema(AccountDto)
  wrong(): AccountDto {
    return accountOf({ id: undefined, displayName: 5, zipCode: 6, adminNote: 7, mail: undefined, password: 8 });
  }

  @Get('/without-nulls')
  @ResponseSchema(AccountDto)
  @ResponseClassTransformOptions({ exposeNullFields: false })
  withoutNulls(): AccountDto {
    return accountOf();
  }

  @Get('/without-title')
  @ResponseSchema(TitledDto)
  withoutTitle(): unknown {
    return { title: null };
  }

  @Get('/dates')
  @ResponseSchema(DatesDto)
  dates(): DatesDto {
    const day = new Date('2025-01-01');
    return Object.assign(new DatesDto(), { days: new Set([day]), day });
  }

  @Get('/untouched', { transformResponse: false })
  @ResponseSchema(AccountDto)
  untouched(): unknown {
    return account;
  }

  @Get('/values')
  @ResponseSchema(AccountDto, { isArray: true })
  async *values(): AsyncGenerator<AccountDto> {
    yield accountOf();
    yield await later(accountOf({ id: 2 }));
  }
}

describe.each(drivers)('the validation of what goes out under names of its own on %s', (_driver, create) => {
  const errors: ResponseValidationError[] = [];

  async function get(
    path: string,
    options: RoutingControllersOptions = {},
  ): Promise<{ status: number; body: any; errors: string[] }> {
    errors.length = 0;
    const server = await listen(
      create({
        controllers: [AccountController],
        responseValidation: true,
        errorFormatter: (error, _action, response) => {
          errors.push(error as ResponseValidationError);
          return response;
        },
        ...options,
      }),
    );
    try {
      const response = await fetch(`${server.url}/accounts${path}`);
      const messages = errors.map(({ message }) => message.replace(/^.* @ResponseSchema\(\): /, ''));
      return { status: response.status, body: await response.json(), errors: messages };
    } finally {
      await server.close();
    }
  }

  const sent = { id: 1, shownName: 'Ada', address: { zip: '00100' }, mail: 'ada@example.com', nickname: null };

  it('never refuses a right result, whatever its decorators say of one direction', async () => {
    expect(await get('/')).toEqual({ status: 200, body: sent, errors: [] });
    expect(await get('/values')).toEqual({ status: 200, body: [sent, { ...sent, id: 2 }], errors: [] });
  });

  it('nor one with the groups, the naming policy or without the null fields of the options', async () => {
    const instanceToPlainOptions = { groups: ['admin'], namingPolicy: snakeCaseNaming, exposeNullFields: false };
    const { nickname, ...withoutNulls } = sent;
    void nickname;

    expect(await get('/', { instanceToPlainOptions })).toEqual({
      status: 200,
      body: { ...withoutNulls, admin_note: 'a note' },
      errors: [],
    });
    expect(await get('/without-nulls')).toEqual({ status: 200, body: withoutNulls, errors: [] });
  });

  it('nor one without a property that a condition of @Exclude() left out', async () => {
    const { mail, ...rest } = sent;
    void mail;

    expect(await get('/hidden')).toEqual({ status: 200, body: { ...rest, shownName: 'hidden' }, errors: [] });
  });

  it('names what is wrong as it goes out, and leaves alone what does not', async () => {
    expect(await get('/wrong')).toMatchObject({
      status: 500,
      body: SERVER_ERROR,
      // The mail has a condition: the result cannot tell whether it left out one that was missing.
      errors: ['id (isInt), shownName (isString), address.zip (isString)'],
    });
    expect(errors[0]?.errors[2]).toEqual({
      property: 'address',
      children: [
        { property: 'zip', value: 6, children: [], constraints: { isString: 'address.zip must be a string' } },
      ],
    });
    expect((await get('/wrong', { instanceToPlainOptions: { groups: ['admin'] } })).errors).toEqual([
      'id (isInt), shownName (isString), address.zip (isString), adminNote (isString)',
    ]);
  });

  it('still refuses a null that no rule accepts, though the options leave the null fields out', async () => {
    const options = { instanceToPlainOptions: { exposeNullFields: false } };

    expect((await get('/without-title', options)).errors).toEqual(['title (isString)']);
    expect(await get('/', options)).toMatchObject({ status: 200 });
  });

  it('shows the values as they went out, not those of the instances made to validate them', async () => {
    const { status, errors: messages } = await get('/dates');

    expect([status, messages]).toEqual([500, ['days[0] (minDate), day (minDate)']]);
    // The Set of the result is a list in JSON.
    const day = new Date('2025-01-01');
    expect(errors[0]?.errors.map(({ property, value }) => [property, value])).toEqual([
      ['days', [day]],
      ['day', day],
    ]);
  });

  it('reads a result that class-transformer leaves as it is by the names of its class', async () => {
    expect(await get('/untouched')).toEqual({ status: 200, body: account, errors: [] });
    expect(await get('/', { classTransformer: false })).toEqual({ status: 200, body: account, errors: [] });
    expect((await get('/wrong', { classTransformer: false })).errors).toEqual([
      'id (isInt), password (isString), displayName (isString), zipCode (isString), adminNote (isString), ' +
        'mail (isEmail)',
    ]);
  });
});

describe.each(drivers)('one class for a request and its response on %s', (_driver, create) => {
  class PostDto {
    @Exclude({ toClassOnly: true })
    @IsInt()
    id: number;

    @IsString()
    title: string;
  }

  @JsonController('/posts')
  class PostController {
    @Post('/')
    @ResponseSchema(PostDto)
    add(@Body() post: PostDto): PostDto {
      if (post.title !== 'forgotten') post.id = 1;
      return post;
    }
  }

  const options = { controllers: [PostController], responseValidation: true };
  const server = serve(() => create(options));

  it('asks the server alone for what the client cannot send, as its two schemas say', async () => {
    const added = await fetch(`${server.url}/posts`, jsonRequest({ title: 'A title' }));
    expect([added.status, await added.json()]).toEqual([200, { id: 1, title: 'A title' }]);
    // The id of the client is not read, so the response has none.
    const forgotten = await fetch(`${server.url}/posts`, jsonRequest({ id: 5, title: 'forgotten' }));
    expect(forgotten.status).toBe(500);

    expect(classSchemasOf(await documentOf(options))).toEqual({
      PostDto: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
      PostDtoOutput: {
        type: 'object',
        properties: { id: { type: 'integer' }, title: { type: 'string' } },
        required: ['id', 'title'],
      },
    });
  });
});

describe.each(drivers)('a rule about the whole object on %s', (_driver, create) => {
  const calls: string[] = [];
  function watch(name: string): { validate: () => boolean } {
    return {
      validate: () => {
        calls.push(name);
        return true;
      },
    };
  }

  @ValidateObject(watch('both'), { name: 'both', properties: ['from', 'to'] })
  @ValidateObject(watch('to'), { name: 'to', properties: ['to'] })
  @ValidateObject(watch('whole'), { name: 'whole' })
  class RangeDto {
    @Expose({ groups: ['admin'] })
    @IsDefined()
    from: number;

    @IsInt()
    to: number;
  }

  @JsonController('/ranges')
  class RangeController {
    @Post('/')
    @ResponseSchema(RangeDto)
    add(@Body() range: RangeDto): RangeDto {
      calls.push('action');
      return range;
    }
  }

  async function callsWith(options: RoutingControllersOptions): Promise<string[]> {
    const server = await listen(create({ ...options, controllers: [RangeController], responseValidation: true }));
    try {
      calls.length = 0;
      const response = await fetch(`${server.url}/ranges`, jsonRequest({ from: 1, to: 2 }));
      expect(response.status).toBe(200);
      return [...calls];
    } finally {
      await server.close();
    }
  }

  it('runs when every property that it lists is validated, and always when it lists none', async () => {
    const groups = { groups: ['admin'] };

    expect(await callsWith({})).toEqual(['to', 'whole', 'action', 'to', 'whole']);
    expect(await callsWith({ plainToInstanceOptions: groups })).toEqual([
      ...['both', 'to', 'whole'],
      'action',
      ...['to', 'whole'],
    ]);
    expect(await callsWith({ plainToInstanceOptions: groups, instanceToPlainOptions: groups })).toEqual([
      ...['both', 'to', 'whole'],
      'action',
      ...['both', 'to', 'whole'],
    ]);
  });
});

describe.each(drivers)('an error of the application in the validation of a response on %s', (_driver, create) => {
  class BrokenDto {
    @Transform(
      () => {
        throw new RangeError('A bug of the application.');
      },
      { toClassOnly: true },
    )
    @IsString()
    name: string;
  }

  @JsonController('/broken')
  class BrokenController {
    @Get('/')
    @ResponseSchema(BrokenDto)
    get(): unknown {
      return { name: 'a' };
    }
  }

  const errors: Error[] = [];
  const server = serve(() =>
    create({
      controllers: [BrokenController],
      responseValidation: true,
      errorFormatter: (error, _action, response) => {
        errors.push(error as Error);
        return response;
      },
    }),
  );

  it('is that error, not a result that does not match', async () => {
    const response = await fetch(`${server.url}/broken`);

    expect([response.status, await response.json()]).toEqual([500, SERVER_ERROR]);
    expect(errors.map(error => [error.name, error.message])).toEqual([['RangeError', 'A bug of the application.']]);
  });
});

describe('the responseValidation option', () => {
  it.each(drivers)('stops the server on %s when it is neither a boolean nor options', (_driver, create) => {
    for (const responseValidation of ['yes', null, []] as never[]) {
      expect(() => create({ controllers, responseValidation })).toThrow(
        new TypeError('The responseValidation option takes true, false, or the options of @kken94/class-validator.'),
      );
    }
  });

  // The results are validated, never changed: a whitelist alone would send the properties that it seems to strip.
  it.each(drivers)(
    'stops the server on %s for a whitelist that does not refuse what it would strip',
    (_driver, create) => {
      const message =
        'The responseValidation option validates the results, it does not change them: `whitelist` alone strips ' +
        'nothing from what is sent. Add `forbidNonWhitelisted: true` to refuse the results with properties that the ' +
        'classes do not declare, or remove `whitelist`; to send only what the classes declare, use `@Exclude()` and ' +
        '`@Expose()` of class-transformer.';

      expect(() => create({ controllers, responseValidation: { whitelist: true } })).toThrow(new TypeError(message));
      expect(() =>
        create({ controllers, responseValidation: { whitelist: true, forbidNonWhitelisted: false } }),
      ).toThrow(new TypeError(message));
      expect(() =>
        create({ controllers, responseValidation: { whitelist: true, forbidNonWhitelisted: true } }),
      ).not.toThrow();
      expect(() => create({ controllers, responseValidation: { whitelist: false } })).not.toThrow();
    },
  );
});

// A class without rules, or with a @ValidateNested() property whose class class-transformer cannot know, would fail
// every response that it validates: the server stops at startup instead, as for the classes of the parameters.
describe('the classes that the responseValidation option validates against', () => {
  class RulelessDto {
    id: number;
  }

  class AddressDto {
    street: string;
  }

  class OrderDto {
    @IsString()
    reference: string;

    @ValidateNested()
    @Type(() => AddressDto)
    address: AddressDto;

    @ValidateNested()
    loose: unknown;
  }

  @JsonController('/checked')
  class CheckedController {
    @Get('/ruleless')
    @ResponseSchema(RulelessDto)
    ruleless(): unknown {
      return { id: 1 };
    }

    @Get('/order')
    @ResponseSchema(OrderDto)
    order(): unknown {
      return {};
    }

    // A class that several actions share is reported once, with the first of them.
    @Get('/rulelesses')
    @ResponseSchema(RulelessDto, { isArray: true })
    rulelesses(): unknown {
      return [{ id: 1 }];
    }

    // Only the classes of the status of the success are validated: the 404 is never checked against its schema.
    @Get('/other-status')
    @ResponseSchema(RulelessDto, { statusCode: 404 })
    @ResponseSchema(UserDto)
    otherStatus(): unknown {
      return { id: 1, email: 'ada@example.com' };
    }
  }

  it.each(drivers)('stop the server on %s when they would refuse every response', (_driver, create) => {
    expect(() => create({ controllers: [CheckedController], responseValidation: true })).toThrow(
      new TypeError(
        [
          'The responseValidation option would refuse every response of these actions:',
          '- CheckedController.ruleless, @ResponseSchema(RulelessDto): RulelessDto has no validation rules, so with ' +
            'forbidUnknownValues every response would fail its validation and get a 500 (unknownValue): add rules ' +
            'to RulelessDto, or set `responseValidation: { forbidUnknownValues: false }`.',
          '- CheckedController.order, @ResponseSchema(OrderDto): AddressDto, the class of OrderDto.address, has no ' +
            'validation rules, so with forbidUnknownValues every response with a value for it would fail its ' +
            'validation and get a 500 (unknownValue): add rules to AddressDto, or set ' +
            '`responseValidation: { forbidUnknownValues: false }`.',
          '- CheckedController.order, @ResponseSchema(OrderDto): OrderDto.loose has @ValidateNested() but no class ' +
            'for its value, which would stay a plain object and fail or skip its validation: add ' +
            '@Type(() => TheClass) to OrderDto.loose.',
        ].join('\n'),
      ),
    );
  });

  it.each(drivers)(
    'let the server start on %s without forbidUnknownValues, or without the option',
    (_driver, create) => {
      @JsonController('/ruleless-only')
      class RulelessController {
        @Get('/')
        @ResponseSchema(RulelessDto)
        get(): unknown {
          return { id: 1 };
        }
      }

      expect(() =>
        create({ controllers: [RulelessController], responseValidation: { forbidUnknownValues: false } }),
      ).not.toThrow();
      expect(() => create({ controllers: [CheckedController] })).not.toThrow();
      expect(() => create({ controllers: [CheckedController], responseValidation: false })).not.toThrow();
    },
  );
});
