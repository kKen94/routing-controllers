import { Transform, Type } from '@kken94/class-transformer';
import { IsInstance, IsInt, IsOptional, IsString, ValidateNested } from '@kken94/class-validator';
import { JSONSchema } from '@kken94/class-validator/json-schema';
import { Decimal128, Long, ObjectId, UUID } from 'bson';
import { Decimal } from 'decimal.js';
import { DateTime, Duration } from 'luxon';
import {
  Body,
  ContentType,
  Get,
  JsonController,
  Param,
  Params,
  Post,
  QueryParams,
  Session,
  UseBefore,
  type ServerSentEvent,
} from '../../src';
import { ResponseSchema } from '../../src/openapi';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { classSchemasOf, documentOf } from '../utilities/openapi';
import { problem, SERVER_ERROR } from '../utilities/problems';
import { jsonRequest, later } from '../utilities/requests';

// The values of the libraries of an application: the ids of a database driver, decimals, dates. class-transformer sends
// them as JSON.stringify() does, and never makes one of what a client sends unless the application says how.

const HEX = '65f0c0c0c0c0c0c0c0c0c0c0';

/**
 * The class of the dates of luxon, whose types declare its constructor private: a decorator takes it with a cast.
 */
const LuxonDate = DateTime as unknown as abstract new () => DateTime;

const VALUES: Readonly<Record<string, object>> = {
  ObjectId: new ObjectId(HEX),
  Decimal128: Decimal128.fromString('12.50'),
  UUID: new UUID('0189d6a1-5b1e-7c3a-9f2d-3b1a2c4d5e6f'),
  Long: Long.fromString('9007199254740993'),
  Decimal: new Decimal('0.1'),
  DateTime: DateTime.fromISO('2026-12-23T10:00:00.000+01:00', { setZone: true }),
  Duration: Duration.fromObject({ hours: 1, minutes: 30 }),
};

/**
 * A class of the application, which class-transformer takes apart.
 */
class Holder {
  @IsOptional()
  value: unknown;

  constructor(value: unknown) {
    this.value = value;
  }
}

/**
 * Where a result holds a value, with what JSON.stringify() writes of a result like it.
 */
const PLACES: Readonly<Record<string, { result: (value: object) => unknown; written: (value: object) => unknown }>> = {
  itself: { result: value => value, written: value => value },
  instance: { result: value => new Holder(value), written: value => ({ value }) },
  object: { result: value => ({ value }), written: value => ({ value }) },
  array: { result: value => [value, value], written: value => [value, value] },
  set: { result: value => new Set([value]), written: value => [value] },
  map: { result: value => new Map([['key', value]]), written: value => ({ key: value }) },
  record: {
    result: value => new Holder({ key: { key: value } }),
    written: value => ({ value: { key: { key: value } } }),
  },
};

/**
 * The functions of the results that were called: none.
 */
const calls: string[] = [];

class Order {
  @Type(() => Decimal)
  total = new Decimal('12.50');

  @Type(() => ObjectId)
  id = new ObjectId(HEX);

  @Type(() => LuxonDate)
  createdAt = DateTime.fromISO('2026-12-23T09:00:00.000Z', { zone: 'utc' });

  // The application writes this one itself.
  @Type(() => Decimal)
  @Transform(({ value }) => (value as Decimal).toFixed(2), { toPlainOnly: true })
  discount = new Decimal('1.5');
}

class Limits {
  @IsInt()
  least!: number;
}

/**
 * The class of a body, a query and a response, whose properties make the values of the libraries from the right text alone.
 */
class Payment {
  @IsInstance(ObjectId)
  @Transform(({ value }) => (typeof value === 'string' && ObjectId.isValid(value) ? new ObjectId(value) : value), {
    toClassOnly: true,
  })
  author!: ObjectId;

  @IsInstance(Decimal)
  @Transform(({ value }) => (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value) ? new Decimal(value) : value), {
    toClassOnly: true,
  })
  amount!: Decimal;

  @IsInstance(LuxonDate)
  @Transform(
    ({ value }) => {
      const date = typeof value === 'string' ? DateTime.fromISO(value, { setZone: true }) : undefined;
      return date?.isValid === true ? date : value;
    },
    { toClassOnly: true },
  )
  paidAt!: DateTime;
}

/**
 * The class of a query, whose other properties say with `@Type()`, or with their rules, what their string holds.
 */
class Range {
  @IsOptional()
  @IsString()
  @Transform(({ value }) => value, { toPlainOnly: true })
  from?: string;

  @ValidateNested()
  @Type(() => Limits)
  @Transform(({ value }) => value, { toClassOnly: true })
  limits!: Limits;

  @IsInstance(ObjectId, { each: true })
  @Transform(({ value }) => (value as string[]).map(id => new ObjectId(id)), { toClassOnly: true })
  all!: ObjectId[];
}

const payment = { author: HEX, amount: '12.50', paidAt: '2026-12-23T10:00:00.000+01:00' };

const session = {
  author: new ObjectId(HEX),
  amount: new Decimal('2.5'),
  paidAt: DateTime.fromISO('2026-12-23T09:00:00.000Z', { zone: 'utc' }),
};

/**
 * Gives the request a session that holds the instances, as one in memory does.
 */
class SessionMiddleware {
  use(requestOrContext: { session?: unknown }, responseOrNext: unknown, next?: () => unknown): unknown {
    requestOrContext.session = session;
    return (next ?? (responseOrNext as () => unknown))();
  }
}

@JsonController()
class LibraryController {
  @Get('/results/:name/:place')
  result(@Param('name') name: string, @Param('place') place: string): unknown {
    return PLACES[place]?.result(VALUES[name] as object);
  }

  @Get('/values/:name')
  async *values(@Param('name') name: string): AsyncGenerator<unknown> {
    yield VALUES[name];
    yield await later(new Holder(VALUES[name]));
  }

  @Get('/events/:name')
  @ContentType('text/event-stream')
  async *events(@Param('name') name: string): AsyncGenerator<ServerSentEvent> {
    yield { id: 1, data: VALUES[name] };
    yield await later({ id: 2, data: new Holder(VALUES[name]) });
  }

  @Get('/order')
  order(): Order {
    return new Order();
  }

  @Get('/functions')
  functions(): unknown {
    const call = (): string => {
      calls.push('called');
      return 'called';
    };
    return new Holder({ call, Class: Order, list: [call, 1, Order], map: new Map([['key', call]]) });
  }

  @Get('/runtime')
  runtime(): unknown {
    return new Holder({
      file: new File(['text'], 'name.txt'),
      blob: new Blob(['text']),
      headers: new Headers({ authorization: 'secret' }),
      error: new Error('A secret of the server.'),
      url: new URL('https://example.com/a?b=c'),
    });
  }

  @Post('/payments')
  pay(@Body() body: Payment): unknown {
    return {
      payment: body,
      classes: [body.author instanceof ObjectId, body.amount instanceof Decimal, body.paidAt instanceof DateTime],
    };
  }

  @Get('/payments')
  find(@QueryParams() query: Payment): unknown {
    return this.pay(query);
  }

  @Get('/payments/:author/:amount/:paidAt')
  findOne(@Params() params: Payment): unknown {
    return this.pay(params);
  }

  @Get('/ranges')
  range(@QueryParams() range: Range): unknown {
    return { from: range.from, limits: range.limits, all: range.all.map(id => id instanceof ObjectId) };
  }

  @Get('/payment')
  @ResponseSchema(Payment)
  payment(): unknown {
    return Object.assign(new Payment(), session);
  }

  @Get('/wrong-payment')
  @ResponseSchema(Payment)
  wrongPayment(): unknown {
    return { ...session, amount: 'a lot' };
  }

  @Get('/session')
  @UseBefore(SessionMiddleware)
  session(@Session() values: Payment): unknown {
    return [values.author === session.author, values.amount === session.amount, values.paidAt === session.paidAt];
  }
}

const written = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe.each(drivers)('the values of other libraries on %s', (_driver, create) => {
  const server = serve(() => create({ controllers: [LibraryController], responseValidation: true }));

  async function get(path: string): Promise<unknown> {
    const response = await fetch(`${server.url}${path}`);
    expect(response.status).toBe(200);
    return response.json();
  }

  describe.each(Object.entries(VALUES))('%s', (name, value) => {
    it.each(Object.entries(PLACES))('goes out as JSON.stringify() writes it (%s)', async (place, { written: like }) => {
      expect(await get(`/results/${name}/${place}`)).toEqual(written(like(value)));
    });

    it('goes out so in the values of a stream and in the data of the events', async () => {
      expect(await get(`/values/${name}`)).toEqual(written([value, { value }]));

      const events = await fetch(`${server.url}/events/${name}`);
      const text = JSON.stringify(value);
      expect(await events.text()).toBe(`id: 1\ndata: ${text}\n\nid: 2\ndata: {"value":${text}}\n\n`);
    });
  });

  it('go out so with their class in @Type() too, unless a @Transform() writes them', async () => {
    expect(await get('/order')).toEqual({
      total: '12.5',
      id: HEX,
      createdAt: '2026-12-23T09:00:00.000Z',
      discount: '1.50',
    });
  });

  it('are never functions, which a result leaves out and a list holds as null', async () => {
    expect(await get('/functions')).toEqual({ value: { list: [null, 1, null], map: {} } });
    expect(calls).toEqual([]);
  });

  it('go out so when they are those of the runtime, an error without its message', async () => {
    expect(await get('/runtime')).toEqual({
      value: { file: {}, blob: {}, headers: {}, error: {}, url: 'https://example.com/a?b=c' },
    });
  });

  it('are made of the right text of a body, and answer any other value with a 400 that names it', async () => {
    const right = await fetch(`${server.url}/payments`, jsonRequest(payment));
    expect({ status: right.status, body: await right.json() }).toEqual({
      status: 200,
      body: { payment: { ...payment, amount: '12.5' }, classes: [true, true, true] },
    });

    const messages = {
      author: 'author must be an instance of ObjectId',
      amount: 'amount must be an instance of Decimal',
      paidAt: 'paidAt must be an instance of DateTime',
    };
    for (const wrong of ['x', 5, {}, null, ['x']]) {
      const response = await fetch(
        `${server.url}/payments`,
        jsonRequest({ author: wrong, amount: wrong, paidAt: wrong }),
      );
      expect({ status: response.status, body: await response.json() }).toEqual({
        status: 400,
        body: problem(
          400,
          'ParamValidationError',
          'Request body is invalid: author (isInstance), amount (isInstance), paidAt (isInstance)',
          {
            errors: Object.entries(messages).map(([property, message]) => ({
              property,
              value: wrong,
              children: [],
              constraints: { isInstance: message },
            })),
          },
        ),
      });
    }
  });

  it('are made of the text of a query and of a route, which is not read as JSON', async () => {
    const made = { payment: { ...payment, amount: '12' }, classes: [true, true, true] };

    // Read as JSON, the digits would be a number.
    expect(await get(`/payments?${String(new URLSearchParams({ ...payment, amount: '12' }))}`)).toEqual(made);
    expect(await get(`/payments/${HEX}/12/${encodeURIComponent(payment.paidAt)}`)).toEqual(made);

    const response = await fetch(`${server.url}/payments?author=x&amount=12&paidAt=${String(DateTime.utc(2026))}`);
    expect({ status: response.status, body: await response.json() }).toEqual({
      status: 400,
      body: problem(400, 'ParamValidationError', 'Query string is invalid: author (isInstance)', {
        errors: [
          {
            property: 'author',
            value: 'x',
            children: [],
            constraints: { isInstance: 'author must be an instance of ObjectId' },
          },
        ],
      }),
    });
  });

  it('leave the class of a @Type() in JSON, and the ids of a list each in its text', async () => {
    expect(await get(`/ranges?limits={"least":1}&all=${HEX}`)).toEqual({ limits: { least: 1 }, all: [true] });
    expect(await get(`/ranges?limits={"least":1}&all=${HEX}&all=${HEX}`)).toMatchObject({ all: [true, true] });

    const response = await fetch(`${server.url}/ranges?limits=least&all=${HEX}`);
    expect({ status: response.status, body: await response.json() }).toMatchObject({
      status: 400,
      body: { name: 'ParameterParseJsonError' },
    });
  });

  it('are kept, the same instances, in a session', async () => {
    expect(await get('/session')).toEqual([true, true, true]);
  });

  it('pass the validation of a response from the text that went out', async () => {
    expect(await get('/payment')).toEqual({ author: HEX, amount: '2.5', paidAt: '2026-12-23T09:00:00.000Z' });

    const wrong = await fetch(`${server.url}/wrong-payment`);
    expect({ status: wrong.status, body: await wrong.json() }).toEqual({ status: 500, body: SERVER_ERROR });
  });
});

describe('the values of other libraries in the document', () => {
  it('are the text of a parameter where a @Transform() makes them, and JSON where nothing does', async () => {
    class Filter {
      @IsInstance(ObjectId)
      @Transform(({ value }) => new ObjectId(value as string), { toClassOnly: true })
      @JSONSchema(() => ({ type: 'string', pattern: '^[0-9a-f]{24}$' }))
      author!: ObjectId;

      @IsInstance(ObjectId)
      other!: ObjectId;
    }

    @JsonController('/filters')
    class FilterController {
      @Get('/')
      list(@QueryParams() filter: Filter): unknown {
        return filter;
      }
    }

    const { paths } = await documentOf({ controllers: [FilterController] });
    expect(paths?.['/filters/']?.get?.parameters).toEqual([
      { name: 'author', in: 'query', required: true, schema: { type: 'string', pattern: '^[0-9a-f]{24}$' } },
      { name: 'other', in: 'query', required: true, content: { 'application/json': { schema: {} } } },
    ]);
  });

  it('have an empty schema, since only the application knows their JSON, or the one of @JSONSchema()', async () => {
    class Transfer {
      @IsInstance(ObjectId)
      account!: ObjectId;

      @IsInstance(Decimal)
      @JSONSchema(() => ({ type: 'string', pattern: String.raw`^\d+(\.\d+)?$` }))
      amount!: Decimal;

      @IsString()
      title!: string;
    }

    @JsonController('/transfers')
    class TransferController {
      @Post('/')
      add(@Body() transfer: Transfer): unknown {
        return transfer;
      }
    }

    expect(classSchemasOf(await documentOf({ controllers: [TransferController] }))).toEqual({
      Transfer: {
        type: 'object',
        properties: {
          account: {},
          amount: { type: 'string', pattern: String.raw`^\d+(\.\d+)?$` },
          title: { type: 'string' },
        },
        required: ['account', 'amount', 'title'],
      },
    });
  });
});
