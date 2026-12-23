import { Readable } from 'node:stream';
import { Type } from '@kken94/class-transformer';
import { IsEmail, IsInt, IsString, ValidateNested } from '@kken94/class-validator';
import Koa from 'koa';
import { ContentType } from '../../src/decorators/content-type.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Header } from '../../src/decorators/header.decorator';
import { HttpCode } from '../../src/decorators/http-code.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Redirect } from '../../src/decorators/redirect.decorator';
import { Res } from '../../src/decorators/res.decorator';
import { ResponseValidationError } from '../../src/error/response-validation-error';
import type { ErrorFormatter, RoutingControllersOptions } from '../../src/index';
import { ResponseSchema } from '../../src/openapi';
import { drivers } from '../utilities/drivers';
import type { ServerFactory } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { problem, SERVER_ERROR } from '../utilities/problems';
import { later } from '../utilities/requests';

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
      expect((await failure('/validated/not-a-list')).message).toBe(
        'The result of ValidatedController.notAList does not match its @ResponseSchema(): isArray',
      );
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

    it('takes the range of the status when no schema has the code itself', async () => {
      expect((await failure('/validated/range')).message).toContain('email (isEmail)');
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

describe('the responseValidation option', () => {
  it.each(drivers)('stops the server on %s when it is neither a boolean nor options', (_driver, create) => {
    expect(() => create({ controllers, responseValidation: 'yes' as never })).toThrow(
      new TypeError('The responseValidation option takes true, false, or the options of @kken94/class-validator.'),
    );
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
