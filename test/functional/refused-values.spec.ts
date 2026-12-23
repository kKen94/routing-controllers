import {
  Discriminator,
  Exclude,
  Expose,
  plainToInstance,
  Transform,
  TransformationError,
  Type,
} from '@kken94/class-transformer';
import { IsInstance, IsInt, IsOptional, IsString, ValidateNested } from '@kken94/class-validator';
import {
  Body,
  Get,
  HeaderParams,
  HttpCode,
  JsonController,
  Post,
  QueryParam,
  QueryParams,
  UnprocessableEntityError,
  type ErrorFormatter,
} from '../../src';
import { ResponseSchema } from '../../src/openapi';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { problem, SERVER_ERROR } from '../utilities/problems';
import { jsonRequest } from '../utilities/requests';

// A function of @Transform() refuses a value with a TransformationError: a 400 when the client sent it, at the place
// that it has there, and a wrong result when the server did.

/** A time zone, whose text the client writes. */
class TimeZone {
  readonly name: string;

  private constructor(name: string) {
    this.name = name;
  }

  static parse(value: unknown): TimeZone {
    if (value === 'UTC' || value === 'Europe/Rome') return new TimeZone(value);
    throw new TransformationError([], 'must be a time zone');
  }
}

class Stop {
  @Expose({ name: 'time_zone' })
  @Transform(({ value }) => TimeZone.parse(value), { toClassOnly: true })
  @Transform(({ value }) => (value as TimeZone).name, { toPlainOnly: true })
  @IsInstance(TimeZone)
  timeZone!: TimeZone;
}

@Discriminator({ property: 'kind', subTypes: () => [{ name: 'card', value: Card }] })
abstract class Payment {}

class Card extends Payment {
  @IsString()
  number!: string;
}

class TooFar extends TransformationError {
  constructor() {
    super([], 'must be nearer');
  }
}

class Trip {
  @IsString()
  title!: string;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => Stop)
  stops?: Stop[];

  @Transform(({ value }) => (value as unknown[]).map(zone => TimeZone.parse(zone)), { toClassOnly: true })
  zones?: TimeZone[];

  /** Read by a call of its own, whose errors have the keys inside the value alone. */
  @Transform(({ value }) => plainToInstance(Payment, value as object), { toClassOnly: true })
  payment?: Payment;

  @Transform(
    () => {
      throw new TooFar();
    },
    { toClassOnly: true },
  )
  distance?: number;

  @Transform(
    () => {
      throw new UnprocessableEntityError('The dates of the trip are over');
    },
    { toClassOnly: true },
  )
  dates?: string;

  @Transform(({ value }) => (value as { missing: { deep: string } }).missing.deep, { toClassOnly: true })
  broken?: string;
}

/** What the server sends: the class that validates it reads the time zone as that of the requests does. */
class TripSummary {
  @IsInt()
  id!: number;

  @Transform(({ value }) => TimeZone.parse(value))
  timeZone!: TimeZone;
}

@JsonController('/trips')
class TripController {
  @Post('/')
  add(@Body() trip: Trip): object {
    return { stops: trip.stops?.map(stop => stop.timeZone.name) ?? [], payment: trip.payment?.constructor.name };
  }

  @Post('/list')
  addAll(@Body({ type: Trip }) trips: Trip[]): number {
    return trips.length;
  }

  @Post('/unvalidated')
  addAnything(@Body({ validate: false }) trip: Trip): string {
    return trip.constructor.name;
  }

  @Post('/hidden')
  addSecret(@Body({ validate: { validationError: { value: false } } }) trip: Trip): string {
    return trip.title;
  }

  @Get('/query')
  find(@QueryParams() stop: Stop): string {
    return stop.timeZone.name;
  }

  @Get('/one')
  findOne(@QueryParam('stop') stop: Stop): string {
    return stop.timeZone.name;
  }

  @Get('/headers')
  read(@HeaderParams() stop: Stop): string {
    return stop.timeZone.name;
  }

  @Get('/sent')
  @ResponseSchema(TripSummary)
  sent(): object {
    return { id: 1, timeZone: 'UTC' };
  }

  @Get('/sent/unknown')
  @ResponseSchema(TripSummary)
  sentUnknown(): object {
    return { id: 1, timeZone: 'Rome' };
  }

  @Get('/called')
  @HttpCode(201)
  called(): object {
    return plainToInstance(Stop, { time_zone: 'Rome' });
  }
}

describe.each(drivers)('a value that a transform refuses, on %s', (_driver, create) => {
  const errors: unknown[] = [];
  const errorFormatter: ErrorFormatter = (error, _action, response) => {
    errors.push(error);
    return response;
  };
  const server = serve(() => create({ controllers: [TripController], responseValidation: true, errorFormatter }));

  async function send(path: string, request?: RequestInit): Promise<{ status: number; body: any }> {
    const response = await fetch(`${server.url}/trips${path}`, request);
    return { status: response.status, body: await response.json() };
  }

  const wrongZone = (property: string, place: string, value?: unknown): object => ({
    property,
    ...(value !== undefined && { value }),
    children: [],
    constraints: { transformation: `${place} must be a time zone` },
  });

  it('is a 400 at the place that the value has in the body, with the names of the client', async () => {
    const trip = { title: 5, stops: [{ time_zone: 'UTC' }, { time_zone: 'Rome' }] };

    expect(await send('/', jsonRequest(trip))).toEqual({
      status: 400,
      body: problem(
        400,
        'ParamValidationError',
        'Request body is invalid: stops[1].time_zone (time_zone must be a time zone)',
        {
          errors: [
            {
              property: 'stops',
              children: [{ property: '1', children: [wrongZone('time_zone', 'time_zone', 'Rome')] }],
            },
          ],
        },
      ),
    });
    expect((await send('/', jsonRequest({ title: 'Italy', stops: [{ time_zone: 'UTC' }] }))).body).toEqual({
      stops: ['UTC'],
    });
  });

  it('is a 400 for the errors of another call, and for a value that such a call makes no instance of', async () => {
    const detailOf = async (trip: object): Promise<unknown> => {
      const { status, body } = await send('/', jsonRequest({ title: 'Italy', ...trip }));
      return [status, body.detail, body.errors];
    };

    expect(await detailOf({ payment: { kind: 'cash' } })).toEqual([
      400,
      'Request body is invalid: payment.kind (isIn)',
      [
        {
          property: 'payment',
          children: [
            {
              property: 'kind',
              value: 'cash',
              children: [],
              constraints: { isIn: 'kind must be one of the following values: card' },
            },
          ],
        },
      ],
    ]);
    expect(await detailOf({ payment: 'cash' })).toEqual([
      400,
      'Request body is invalid: payment ' +
        '(payment must be an object, not a string, to become an instance of Payment)',
      [
        {
          property: 'payment',
          value: 'cash',
          children: [],
          constraints: {
            transformation: 'payment must be an object, not a string, to become an instance of Payment',
          },
        },
      ],
    ]);
    expect(await detailOf({ distance: 9 })).toEqual([
      400,
      'Request body is invalid: distance (distance must be nearer)',
      [
        {
          property: 'distance',
          value: 9,
          children: [],
          constraints: { transformation: 'distance must be nearer' },
        },
      ],
    ]);
  });

  it('reports the other items of a list body, each a value of its own', async () => {
    const { status, body } = await send(
      '/list',
      jsonRequest([{ title: 'a', stops: [{ time_zone: 'Rome' }] }, { title: 5 }, { title: 'a' }]),
    );

    expect(status).toBe(400);
    expect(body.detail).toBe(
      'Request body is invalid: [0].stops[0].time_zone (time_zone must be a time zone), [1].title (isString)',
    );
  });

  it('is a 400 in the other parameters, whose own value is left out where the parameter hides it', async () => {
    expect((await send('/query?time_zone=Rome')).body.errors).toEqual([wrongZone('time_zone', 'time_zone', 'Rome')]);
    expect((await send('/one?stop={"time_zone":"Rome"}')).body.errors).toEqual([
      wrongZone('time_zone', 'time_zone', 'Rome'),
    ]);
    expect((await send('/headers', { headers: { time_zone: 'Rome' } })).body.errors).toEqual([
      wrongZone('time_zone', 'time_zone'),
    ]);
    expect((await send('/hidden', jsonRequest({ stops: [{ time_zone: 'Rome' }] }))).body.errors).toEqual([
      { property: 'stops', children: [{ property: '0', children: [wrongZone('time_zone', 'time_zone')] }] },
    ]);
  });

  it('is a 400 with validate: false too, since there is no instance', async () => {
    const { status, body } = await send('/unvalidated', jsonRequest({ stops: [{ time_zone: 'Rome' }] }));

    expect([status, body.detail]).toEqual([
      400,
      'Request body is invalid: stops[0].time_zone (time_zone must be a time zone)',
    ]);
  });

  it('keeps the status of an HttpError, and answers 500 to any other error', async () => {
    const over = await send('/', jsonRequest({ title: 'Italy', dates: '2020' }));

    expect([over.status, over.body.detail]).toEqual([422, 'The dates of the trip are over']);
    errors.length = 0;
    expect(await send('/', jsonRequest({ title: 'Italy', broken: 'a' }))).toEqual({ status: 500, body: SERVER_ERROR });
    expect(errors).toEqual([expect.any(TypeError)]);
  });

  it('is a wrong result when the server sends it, and a 500 when the action makes it', async () => {
    expect(await send('/sent')).toEqual({ status: 200, body: { id: 1, timeZone: 'UTC' } });
    errors.length = 0;
    expect(await send('/sent/unknown')).toEqual({ status: 500, body: SERVER_ERROR });
    expect(errors).toEqual([
      expect.objectContaining({
        name: 'ResponseValidationError',
        message:
          'The result of TripController.sentUnknown does not match its @ResponseSchema(): ' +
          'timeZone (timeZone must be a time zone)',
        errors: [wrongZone('timeZone', 'timeZone', 'Rome')],
      }),
    ]);
    errors.length = 0;
    expect(await send('/called')).toEqual({ status: 500, body: SERVER_ERROR });
    expect(errors).toEqual([expect.any(TransformationError)]);
  });
});

// `forbidNonWhitelisted` also refuses the keys that class-transformer leaves out of the instance: they are in what the
// client sent, or in what goes out, and the class does not take them.
describe.each(drivers)('a property that the class does not take, on %s', (_driver, create) => {
  class Account {
    @IsString()
    @Expose({ name: 'first_name' })
    firstName!: string;

    @Exclude()
    isAdmin?: boolean;

    @Exclude({ toPlainOnly: true })
    @IsString()
    password?: string = 'none';

    @Expose()
    get initial(): string {
      return this.firstName.slice(0, 1);
    }
  }

  @JsonController('/accounts')
  class AccountController {
    @Post('/')
    add(@Body() account: Account): string {
      return account.firstName;
    }

    @Get('/instance')
    @ResponseSchema(Account)
    instance(): Account {
      return Object.assign(new Account(), { firstName: 'Ada', isAdmin: true });
    }

    @Get('/leak')
    @ResponseSchema(Account)
    leak(): object {
      return { first_name: 'Ada', initial: 'A', isAdmin: true, note: undefined };
    }

    @Get('/own-name')
    @ResponseSchema(Account)
    ownName(): object {
      return { first_name: 'Ada', firstName: 'Ada' };
    }
  }

  const strict = { whitelist: true, forbidNonWhitelisted: true };
  const errors: unknown[] = [];
  const server = serve(() =>
    create({
      controllers: [AccountController],
      validation: strict,
      responseValidation: strict,
      errorFormatter: (error, _action, response) => {
        errors.push(error);
        return response;
      },
    }),
  );

  it('is a 400, by the key that the client sent', async () => {
    const response = await fetch(
      `${server.url}/accounts`,
      jsonRequest({ first_name: 'Ada', firstName: 'Eve', isAdmin: true, initial: 'B', password: 'x' }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      detail:
        'Request body is invalid: firstName (whitelistValidation), isAdmin (whitelistValidation), ' +
        'initial (whitelistValidation)',
      errors: [
        {
          property: 'firstName',
          value: 'Eve',
          constraints: { whitelistValidation: 'property firstName should not exist' },
        },
        { property: 'isAdmin', value: true },
        { property: 'initial', value: 'B' },
      ],
    });
  });

  it('is a wrong result when the server sends it, and what the class exposes is not', async () => {
    const sent = async (path: string): Promise<unknown[]> => {
      errors.length = 0;
      const response = await fetch(`${server.url}/accounts${path}`);
      return [response.status, await response.json(), ...errors.map(error => (error as Error).message)];
    };

    expect(await sent('/instance')).toEqual([200, { first_name: 'Ada', initial: 'A' }]);
    expect(await sent('/leak')).toEqual([
      500,
      SERVER_ERROR,
      'The result of AccountController.leak does not match its @ResponseSchema(): isAdmin (whitelistValidation)',
    ]);
    expect(await sent('/own-name')).toEqual([
      500,
      SERVER_ERROR,
      'The result of AccountController.ownName does not match its @ResponseSchema(): ' +
        'firstName (whitelistValidation)',
    ]);
  });
});
