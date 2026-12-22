import { Type } from '@kken94/class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Min,
  MinLength,
  Validate,
  ValidateNested,
  ValidationError,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from '@kken94/class-validator';
import {
  AnyClass,
  BadRequestError,
  Body,
  Get,
  getMetadataArgsStorage,
  HttpError,
  JsonController,
  Post,
  QueryParam,
  QueryParams,
  Req,
  RoutingControllersOptions,
  ParamValidationError,
  SessionParam,
} from '../../src';
import { createExpressServer } from '../../src/express';
import { createKoaServer } from '../../src/koa';
import { Listening, listen } from '../utilities/listen';
import { problem, PROBLEM_JSON } from '../utilities/problems';

// Validation with the forks, on both drivers.

class Item {
  @IsString()
  @MinLength(3)
  name: string;
}

class Address {
  @IsString()
  street: string;
}

class Order {
  @IsString()
  reference: string;

  @ValidateNested()
  @Type(() => Address)
  address: Address;
}

class Page {
  @IsInt()
  @Min(1)
  limit: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

@ValidatorConstraint({ name: 'database' })
class ThrowingConstraint implements ValidatorConstraintInterface {
  validate(): boolean {
    throw new Error('the database is down');
  }
}

@ValidatorConstraint({ name: 'remote', async: true })
class RejectingConstraint implements ValidatorConstraintInterface {
  validate(): Promise<boolean> {
    return Promise.reject(new Error('the remote check timed out'));
  }
}

class Checked {
  @Validate(ThrowingConstraint)
  name: string;
}

class RemotelyChecked {
  @Validate(RejectingConstraint)
  name: string;
}

function defineControllers(): AnyClass[] {
  @JsonController('/validation')
  class ValidationController {
    @Post('/item')
    item(@Body() item: Item): unknown {
      return { isItem: item instanceof Item, item };
    }

    @Post('/items')
    items(@Body({ type: Item }) items: Item[]): unknown {
      return { allItems: items.every(item => item instanceof Item), items };
    }

    @Post('/plain', { transformRequest: false })
    plain(@Body() item: Item): unknown {
      return { isItem: item instanceof Item, item };
    }

    @Post('/order')
    order(@Body() order: Order): unknown {
      return { isAddress: order.address instanceof Address };
    }

    @Get('/page')
    page(@QueryParams() page: Page, @Req() request: any): unknown {
      return { limit: page.limit, active: page.active, isPage: page instanceof Page, rawLimit: request.query.limit };
    }

    @Get('/filter')
    filter(@QueryParam('filter') filter: Item): unknown {
      return { isItem: filter instanceof Item };
    }

    @Get('/filters')
    filters(@QueryParam('filter', { type: Item, isArray: true }) filters: Item[]): unknown {
      return { allItems: filters.every(filter => filter instanceof Item), filters };
    }

    @Post('/throwing')
    throwing(@Body() checked: Checked): unknown {
      return checked;
    }

    @Post('/rejecting')
    rejecting(@Body() checked: RemotelyChecked): unknown {
      return checked;
    }

    @Get('/session')
    session(@SessionParam('user') user: string): unknown {
      return { user };
    }
  }
  return [ValidationController];
}

const drivers: [string, (options: RoutingControllersOptions) => any][] = [
  ['express', options => createExpressServer(options)],
  ['koa', options => createKoaServer(options)],
];

describe.each(drivers)('validation on %s', (driver, create) => {
  let server: Listening;
  let controllers: AnyClass[];

  beforeAll(() => {
    getMetadataArgsStorage().reset();
    controllers = defineControllers();
  });

  async function start(options: RoutingControllersOptions = {}): Promise<void> {
    server = await listen(create({ controllers, ...options }));
  }

  afterEach(() => server.close());

  async function post(path: string, body: unknown): Promise<{ status: number; body: any; type: string | null }> {
    const response = await fetch(`${server.url}/validation${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json(), type: response.headers.get('content-type') };
  }

  async function get(path: string): Promise<{ status: number; body: any; type: string | null }> {
    const response = await fetch(`${server.url}/validation${path}`);
    return { status: response.status, body: await response.json(), type: response.headers.get('content-type') };
  }

  it('answers a 400 whose errors are those of class-validator, without the submitted object (#37, #38)', async () => {
    // Development mode is off by default; it would add the stack.
    await start();

    const response = await post('/item', { name: 1 });

    expect(response.status).toBe(400);
    expect(response.type).toBe(PROBLEM_JSON);
    expect(response.body).toEqual(
      problem(400, 'ParamValidationError', 'Request body is invalid: name (isString, minLength)', {
        errors: [
          {
            property: 'name',
            value: 1,
            children: [],
            constraints: {
              isString: 'name must be a string',
              minLength: 'name must be longer than or equal to 3 characters',
            },
          },
        ],
      }),
    );
  });

  it('adds the target with validationError.target, and hides the values with validationError.value false', async () => {
    await start({ validation: { validationError: { target: true, value: false } } });

    const response = await post('/item', { name: 'ab' });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual([
      {
        target: { name: 'ab' },
        property: 'name',
        children: [],
        constraints: { minLength: 'name must be longer than or equal to 3 characters' },
      },
    ]);
  });

  it('names a named parameter in the 400', async () => {
    await start();

    const response = await get(`/filter?filter=${encodeURIComponent(JSON.stringify({ name: 'x' }))}`);

    expect(response.status).toBe(400);
    expect(response.body.detail).toBe('Query parameter "filter" is invalid: name (minLength)');
    expect(response.body.paramName).toBe('filter');
  });

  it('parses and validates each value of a repeated query parameter of a class array (#2)', async () => {
    await start();
    const query = (...values: unknown[]): string =>
      values.map(value => `filter=${encodeURIComponent(JSON.stringify(value))}`).join('&');

    const one = await get(`/filters?${query({ name: 'first' })}`);
    const two = await get(`/filters?${query({ name: 'first' }, { name: 'second' })}`);
    const invalid = await get(`/filters?${query({ name: 'first' }, { name: 1 })}`);
    const malformed = await get(`/filters?${query({ name: 'first' })}&filter=%7B`);

    expect(one).toMatchObject({ status: 200, body: { allItems: true, filters: [{ name: 'first' }] } });
    expect(two).toMatchObject({
      status: 200,
      body: { allItems: true, filters: [{ name: 'first' }, { name: 'second' }] },
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.errors.map((error: ValidationError) => error.property)).toEqual(['1']);
    expect(malformed).toMatchObject({ status: 400, body: { name: 'ParameterParseJsonError' } });
  });

  it('answers a 500 when a validator throws, since the client is not at fault (#6)', async () => {
    await start();

    expect((await post('/throwing', { name: 'x' })).status).toBe(500);
    expect((await post('/rejecting', { name: 'x' })).status).toBe(500);
  });

  it('validates each item of an array parameter, with the index of each invalid item (#2)', async () => {
    await start();

    const valid = await post('/items', [{ name: 'first' }, { name: 'second' }]);
    const invalid = await post('/items', [{ name: 'first' }, { name: 1 }, 'text']);

    expect(valid.status).toBe(200);
    expect(valid.body).toEqual({ allItems: true, items: [{ name: 'first' }, { name: 'second' }] });
    expect(invalid.status).toBe(400);
    expect(invalid.body.errors.map((error: ValidationError) => error.property)).toEqual(['1', '2']);
    expect(invalid.body.errors[0]).toEqual({
      property: '1',
      value: { name: 1 },
      children: [
        {
          property: 'name',
          value: 1,
          children: [],
          constraints: {
            isString: 'name must be a string',
            minLength: 'name must be longer than or equal to 3 characters',
          },
        },
      ],
      constraints: {},
    });
    expect(invalid.body.errors[1].children[0].constraints).toEqual({
      unknownValue: 'the value must be an object, not a string',
    });
    expect(invalid.body.detail).toBe(
      'Request body is invalid: [1].name (isString, minLength), [2] (the value must be an object, not a string)',
    );
  });

  it('gives an invalid item the array as its target, and hides the item, with the validationError options', async () => {
    await start({ validation: { validationError: { target: true, value: false } } });

    const invalid = await post('/items', [{ name: 'first' }, { name: 'x' }]);

    expect(invalid.status).toBe(400);
    expect(invalid.body.errors).toEqual([
      {
        target: [{ name: 'first' }, { name: 'x' }],
        property: '1',
        children: [
          {
            target: { name: 'x' },
            property: 'name',
            children: [],
            constraints: { minLength: 'name must be longer than or equal to 3 characters' },
          },
        ],
        constraints: {},
      },
    ]);
  });

  it('validates with transformRequest false, and gives the action the plain value (#2)', async () => {
    await start();

    expect((await post('/plain', { name: 1 })).status).toBe(400);
    expect((await post('/plain', { name: 'valid' })).body).toEqual({ isItem: false, item: { name: 'valid' } });
  });

  it('rejects a value that cannot be an instance, such as an array for a class (#40)', async () => {
    await start();

    const response = await post('/item', [{ name: 'valid' }]);

    expect(response.status).toBe(400);
    expect(response.body).toEqual(
      problem(400, 'ParamValidationError', 'Request body is invalid: the value must be an object, not an array', {
        errors: [
          { property: '', children: [], constraints: { unknownValue: 'the value must be an object, not an array' } },
        ],
      }),
    );
  });

  it.each([
    ['an array', '[1]'],
    ['a string', '"secret"'],
    ['a number', '42'],
    ['a boolean', 'true'],
  ])('says that %s is no object, without quoting it', async (kind, json) => {
    await start({ validation: { forbidUnknownValues: false } });

    const response = await get(`/filter?filter=${encodeURIComponent(json)}`);

    expect(response.status).toBe(400);
    expect(response.body.detail).toBe(`Query parameter "filter" is invalid: the value must be an object, not ${kind}`);
    expect(response.body.errors[0].constraints).toEqual({
      unknownValue: `the value must be an object, not ${kind}`,
    });
  });

  it('says that an item of a list is null', async () => {
    await start();

    const response = await post('/items', [null]);

    expect(response.status).toBe(400);
    expect(response.body.detail).toBe('Request body is invalid: [0] (the value must be an object, not null)');
  });

  it('names the constraint when the default messages are dismissed', async () => {
    await start({ validation: { dismissDefaultMessages: true } });

    const response = await post('/item', [{ name: 'valid' }]);

    expect(response.status).toBe(400);
    expect(response.body.detail).toBe('Request body is invalid: unknownValue');
    expect(response.body.errors[0].constraints).toEqual({ unknownValue: '' });
  });

  it('builds and validates nested classes given with @Type (#40)', async () => {
    await start();

    expect((await post('/order', { reference: 'A1', address: { street: 'Main' } })).body).toEqual({
      isAddress: true,
    });
    const invalid = await post('/order', { reference: 'A1', address: { street: 42 } });
    expect(invalid.status).toBe(400);
    expect(invalid.body.errors[0].property).toBe('address');
    expect(invalid.body.errors[0].children[0].constraints).toEqual({ isString: 'street must be a string' });
  });

  it('converts the query to the types of the class, and leaves the query of the request as it was (#20)', async () => {
    await start();

    const response = await get('/page?limit=5&active=true');

    expect(response.body).toEqual({ limit: 5, active: true, isPage: true, rawLimit: '5' });
    expect((await get('/page?limit=0')).status).toBe(400);
  });

  it('answers a JSON error when reading a parameter throws, through the error handler (#15)', async () => {
    await start();

    // No session middleware: reading the session property throws.
    const response = await get('/session');

    expect(response.status).toBe(500);
    expect(response.type).toBe(PROBLEM_JSON);
  });
});

describe('ParamValidationError', () => {
  it('is a BadRequestError and an HttpError, with the errors of class-validator', () => {
    const errors = [Object.assign(new ValidationError(), { property: 'name', constraints: { isString: 'no' } })];
    const error = new ParamValidationError({ type: 'body' } as any, errors);

    expect(error).toBeInstanceOf(ParamValidationError);
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error).toBeInstanceOf(HttpError);
    expect(error.httpCode).toBe(400);
    expect(error.name).toBe('ParamValidationError');
    expect(error.errors).toBe(errors);
    expect('paramName' in error).toBe(false);
  });
});
