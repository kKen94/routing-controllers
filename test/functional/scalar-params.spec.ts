import { IsBoolean, IsDate, IsInt, IsOptional } from '@kken94/class-validator';
import express from 'express';
import Koa from 'koa';
import { BodyParam } from '../../src/decorators/body-param.decorator';
import { CookieParam } from '../../src/decorators/cookie-param.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { HeaderParam } from '../../src/decorators/header-param.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { QueryParam } from '../../src/decorators/query-param.decorator';
import { QueryParams } from '../../src/decorators/query-params.decorator';
import { useExpressServer } from '../../src/express';
import { useKoaServer } from '../../src/koa';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { problem } from '../utilities/problems';
import { jsonRequest } from '../utilities/requests';

// A parameter of one String, Number, Boolean or Date value receives a value of that type, or the request is answered
// with a 400: a repeated query parameter, or an object from a JSON body or the extended query parser, never slips past
// a check such as `limit > 100`, nor reaches a database query as an operator such as {"$ne": null}.
// Lists are for the parameters declared as lists; the items of a list from the query are strings, never objects.

class Window {
  @IsOptional()
  @IsInt()
  limit?: number;

  @IsOptional()
  @IsDate()
  since?: Date;
}

class Switches {
  @IsOptional()
  @IsBoolean()
  debug?: boolean;
}

@JsonController('/scalars')
class ScalarController {
  @Get('/window')
  window(@QueryParams() window: Window): unknown {
    return { limit: window.limit, since: window.since?.toISOString() };
  }

  @Get('/limit')
  limit(@QueryParam('limit') limit: number): unknown {
    return { limit };
  }

  @Get('/role')
  role(@QueryParam('role') role: string): unknown {
    return { role };
  }

  @Get('/flag')
  flag(@QueryParam('flag') flag: boolean): unknown {
    return { flag };
  }

  @Get('/switches')
  switches(@QueryParams() switches: Switches): unknown {
    return { debug: switches.debug };
  }

  @Get('/header-flag')
  headerFlag(@HeaderParam('x-flag') flag: boolean): unknown {
    return { flag };
  }

  @Get('/cookie-flag')
  cookieFlag(@CookieParam('flag') flag: boolean): unknown {
    return { flag };
  }

  @Get('/since')
  since(@QueryParam('since') since: Date): unknown {
    return { since: since.toISOString() };
  }

  @Post('/login')
  login(@BodyParam('password') password: string, @BodyParam('age') age: number): unknown {
    return { password, age };
  }

  @Get('/ids')
  ids(@QueryParam('ids', { isArray: true, type: Number }) ids: number[]): unknown {
    return { ids };
  }

  @Get('/tags')
  tags(@QueryParam('tags') tags: string[]): unknown {
    return { tags };
  }

  @Get('/names')
  names(@QueryParam('names', { type: String }) names: string[]): unknown {
    return { names };
  }

  @Get('/filters')
  filters(@QueryParam('filters', { type: Object }) filters: object[]): unknown {
    return { filters };
  }

  @Get('/some-filters')
  someFilters(@QueryParam('filters', { type: Object, isArray: true }) filters: unknown): unknown {
    return { filters };
  }

  @Post('/body-tags')
  bodyTags(@BodyParam('tags') tags: unknown[]): unknown {
    return { tags };
  }

  @Post('/body-names')
  bodyNames(@BodyParam('names', { type: String }) names: string[]): unknown {
    return { names };
  }

  @Post('/body-text')
  bodyText(@BodyParam('value') value: string): unknown {
    return { value };
  }

  @Post('/body-number')
  bodyNumber(@BodyParam('value') value: number): unknown {
    return { value };
  }

  @Post('/body-boolean')
  bodyBoolean(@BodyParam('value') value: boolean): unknown {
    return { value };
  }

  @Post('/body-date')
  bodyDate(@BodyParam('value') value: Date): unknown {
    return { value: value.toISOString() };
  }

  @Post('/body-numbers')
  bodyNumbers(@BodyParam('values', { type: Number, isArray: true }) values: number[]): unknown {
    return { values };
  }

  @Post('/body-flags')
  bodyFlags(@BodyParam('flags', { type: Boolean, isArray: true }) flags: boolean[]): unknown {
    return { flags };
  }
}

/**
 * The status and the JSON body of a response.
 */
async function answer(response: Promise<Response>): Promise<{ status: number; body: unknown }> {
  const received = await response;
  return { status: received.status, body: await received.json() };
}

function invalid(name: string, type: string): { status: number; body: unknown } {
  return {
    status: 400,
    body: problem(
      400,
      'ParamNormalizationError',
      `Given parameter ${name} is invalid: its value cannot be parsed into ${type}.`,
    ),
  };
}

describe.each(drivers)('parameters of one value on %s', (_driver, create) => {
  const server = serve(() => create({ controllers: [ScalarController] }));

  it('answer a repeated query parameter with a 400', async () => {
    expect(await answer(fetch(`${server.url}/scalars/limit?limit=1&limit=99999`))).toEqual(invalid('limit', 'number'));
    expect(await answer(fetch(`${server.url}/scalars/role?role=user&role=admin`))).toEqual(invalid('role', 'string'));
    expect(await answer(fetch(`${server.url}/scalars/flag?flag=true&flag=false`))).toEqual(invalid('flag', 'boolean'));
    expect(await answer(fetch(`${server.url}/scalars/limit?limit=5`))).toEqual({ status: 200, body: { limit: 5 } });
  });

  it('answer an object or a list from a JSON body with a 400', async () => {
    const login = (body: unknown): Promise<Response> => fetch(`${server.url}/scalars/login`, jsonRequest(body));

    expect(await answer(login({ password: { $ne: null }, age: 30 }))).toEqual(invalid('password', 'string'));
    expect(await answer(login({ password: 'secret', age: { $gt: 0 } }))).toEqual(invalid('age', 'number'));
    expect(await answer(login({ password: ['secret'], age: 30 }))).toEqual(invalid('password', 'string'));
    expect(await answer(login({ password: 'secret', age: 30 }))).toEqual({
      status: 200,
      body: { password: 'secret', age: 30 },
    });
  });

  it('keep the lists of the parameters declared as lists', async () => {
    expect(await answer(fetch(`${server.url}/scalars/ids?ids=1&ids=2`))).toEqual({
      status: 200,
      body: { ids: [1, 2] },
    });
    expect(await answer(fetch(`${server.url}/scalars/ids?ids=3`))).toEqual({ status: 200, body: { ids: [3] } });
    expect(await answer(fetch(`${server.url}/scalars/tags?tags=a&tags=b`))).toEqual({
      status: 200,
      body: { tags: ['a', 'b'] },
    });
    expect(await answer(fetch(`${server.url}/scalars/tags?tags=a`))).toEqual({ status: 200, body: { tags: ['a'] } });
    expect(await answer(fetch(`${server.url}/scalars/names?names=a&names=b`))).toEqual({
      status: 200,
      body: { names: ['a', 'b'] },
    });
    expect(await answer(fetch(`${server.url}/scalars/names?names=a`))).toEqual({ status: 200, body: { names: ['a'] } });
  });

  it('parse each JSON of a list of objects, declared as an array or with isArray', async () => {
    const [first, second] = [{ field: 'a' }, { field: 'b' }];
    const query = (...values: unknown[]): string =>
      values.map(value => `filters=${encodeURIComponent(JSON.stringify(value))}`).join('&');
    for (const path of ['filters', 'some-filters']) {
      const filters = (text: string): Promise<{ status: number; body: unknown }> =>
        answer(fetch(`${server.url}/scalars/${path}?${text}`));

      expect(await filters(query(first))).toEqual({ status: 200, body: { filters: [first] } });
      expect(await filters(query(first, second))).toEqual({ status: 200, body: { filters: [first, second] } });
      expect(await filters(query([first, second]))).toEqual({ status: 200, body: { filters: [first, second] } });
      expect((await filters('filters=a&filters=b')).status).toBe(400);
    }
  });

  it('keep the items of an untyped list from a JSON body, which the type option checks', async () => {
    const items = ['a', { $ne: null }, 1];

    expect(await answer(fetch(`${server.url}/scalars/body-tags`, jsonRequest({ tags: items })))).toEqual({
      status: 200,
      body: { tags: items },
    });
    expect(await answer(fetch(`${server.url}/scalars/body-names`, jsonRequest({ names: items })))).toEqual(
      invalid('names', 'string'),
    );
  });
});

// A JSON body gives its values with their JSON types: a parameter takes the JSON type it declares, or a string that
// converts to it, so that a string parameter holds a string and a boolean one true or false.
describe.each(drivers)('parameters of one value from a JSON body on %s', (_driver, create) => {
  const server = serve(() => create({ controllers: [ScalarController] }));

  function post(path: string, body: unknown): Promise<{ status: number; body: unknown }> {
    return answer(fetch(`${server.url}/scalars/${path}`, jsonRequest(body)));
  }

  it('take the JSON type that they declare', async () => {
    expect(await post('body-text', { value: 'text' })).toEqual({ status: 200, body: { value: 'text' } });
    expect(await post('body-number', { value: 30 })).toEqual({ status: 200, body: { value: 30 } });
    expect(await post('body-boolean', { value: false })).toEqual({ status: 200, body: { value: false } });
    expect(await post('body-date', { value: 0 })).toEqual({ status: 200, body: { value: '1970-01-01T00:00:00.000Z' } });
  });

  it('convert a string to the type that they declare', async () => {
    expect(await post('body-number', { value: '30' })).toEqual({ status: 200, body: { value: 30 } });
    expect(await post('body-boolean', { value: 'true' })).toEqual({ status: 200, body: { value: true } });
    expect(await post('body-date', { value: '2026-12-16T10:00:00Z' })).toEqual({
      status: 200,
      body: { value: '2026-12-16T10:00:00.000Z' },
    });
  });

  it('answer a value of another JSON type with a 400', async () => {
    expect(await post('body-text', { value: 123 })).toEqual(invalid('value', 'string'));
    expect(await post('body-text', { value: true })).toEqual(invalid('value', 'string'));
    expect(await post('body-number', { value: true })).toEqual(invalid('value', 'number'));
    expect(await post('body-boolean', { value: 1 })).toEqual(invalid('value', 'boolean'));
    expect(await post('body-boolean', { value: 0 })).toEqual(invalid('value', 'boolean'));
    expect(await post('body-date', { value: true })).toEqual(invalid('value', 'date'));
  });

  it('receive a null as it is: a missing value, which has no type to convert to', async () => {
    for (const path of ['body-text', 'body-number', 'body-boolean']) {
      expect(await post(path, { value: null })).toEqual({ status: 200, body: { value: null } });
    }
    expect(await post('body-numbers', { values: null })).toEqual({ status: 200, body: { values: null } });
  });

  it('receive a single value of a list as a list of one, whatever its JSON type', async () => {
    expect(await post('body-numbers', { values: 5 })).toEqual({ status: 200, body: { values: [5] } });
    expect(await post('body-numbers', { values: '5' })).toEqual({ status: 200, body: { values: [5] } });
    expect(await post('body-flags', { flags: true })).toEqual({ status: 200, body: { flags: [true] } });
    expect(await post('body-tags', { tags: 5 })).toEqual({ status: 200, body: { tags: [5] } });
    expect(await post('body-tags', { tags: false })).toEqual({ status: 200, body: { tags: [false] } });
    expect(await post('body-tags', { tags: 'a' })).toEqual({ status: 200, body: { tags: ['a'] } });
    expect(await post('body-numbers', { values: true })).toEqual(invalid('values', 'number'));
  });

  it('answer an item of another JSON type in a list with a 400', async () => {
    expect(await post('body-numbers', { values: [1, '2'] })).toEqual({ status: 200, body: { values: [1, 2] } });
    expect(await post('body-numbers', { values: [1, true] })).toEqual(invalid('values', 'number'));
    expect(await post('body-numbers', { values: [1, null] })).toEqual(invalid('values', 'number'));
  });
});

// Numbers and dates are converted as class-transformer converts them: a number from a finite decimal number, a date
// from a date-time of RFC 3339 with an offset, which is the same instant on every server, whatever its time zone.
describe.each(drivers)('strict conversions of strings on %s', (_driver, create) => {
  const server = serve(() => create({ controllers: [ScalarController] }));

  function get(path: string): Promise<{ status: number; body: unknown }> {
    return answer(fetch(`${server.url}/scalars/${path}`));
  }

  it('convert finite decimal numbers', async () => {
    for (const [text, number] of [
      ['42', 42],
      ['-1.5', -1.5],
      ['%2B7', 7],
      ['1e3', 1000],
      ['2.5E-1', 0.25],
      ['007', 7],
    ] as const) {
      expect(await get(`limit?limit=${text}`)).toEqual({ status: 200, body: { limit: number } });
    }
  });

  it('answer other numbers with a 400: blanks, other bases, infinities and other notations', async () => {
    for (const text of ['%20', '%201', '1%20', '0x10', '0b1', '0o7', 'Infinity', '-Infinity', 'NaN', '1e400']) {
      expect(await get(`limit?limit=${text}`)).toEqual(invalid('limit', 'number'));
    }
    for (const text of ['.5', '5.', '1_000', '1,5', '1e', '%2B-1', 'abc']) {
      expect(await get(`limit?limit=${text}`)).toEqual(invalid('limit', 'number'));
    }
  });

  it('convert date-times of RFC 3339 with an offset, as the instant they name', async () => {
    for (const [text, instant] of [
      ['2026-12-16T10:00:00Z', '2026-12-16T10:00:00.000Z'],
      ['2026-12-16T11:00:00%2B01:00', '2026-12-16T10:00:00.000Z'],
      ['2026-12-16T06:30:00.250-03:30', '2026-12-16T10:00:00.250Z'],
      ['2026-12-16t10:00:00.1234z', '2026-12-16T10:00:00.123Z'],
      ['2024-02-29T23:59:59Z', '2024-02-29T23:59:59.000Z'],
    ] as const) {
      expect(await get(`since?since=${text}`)).toEqual({ status: 200, body: { since: instant } });
    }
  });

  it('answer other dates with a 400: without a time or an offset, or with fields out of their range', async () => {
    for (const text of [
      '2026-12-16',
      '2026-12-16T10:00:00',
      '2026-12-16%2010:00:00Z',
      'Dec%2025%202026',
      '1797442311000',
      '2026-02-29T00:00:00Z',
      '2026-04-31T00:00:00Z',
      '2026-13-01T00:00:00Z',
      '2026-12-16T24:00:00Z',
      '2026-12-16T23:60:00Z',
      '2026-12-16T23:59:60Z',
      '2026-12-16T10:00:60Z',
      '2026-12-16T10:00:00%2B24:00',
      '2026-12-16T10:00:00%2B01:60',
      '2026-12-16T10:00:00%2B0100',
    ]) {
      expect(await get(`since?since=${text}`)).toEqual(invalid('since', 'date'));
    }
  });

  it('apply the same rules to the strings of the properties of a class of the query', async () => {
    expect(await get('window?limit=7&since=2026-12-16T11:00:00%2B01:00')).toEqual({
      status: 200,
      body: { limit: 7, since: '2026-12-16T10:00:00.000Z' },
    });
    expect(await get('window?limit=0x10')).toEqual(invalid('limit', 'number'));
    expect(await get('window?since=2026-12-16')).toEqual(invalid('since', 'date'));
  });

  // A name without a value in the query string, such as `?debug`, is a flag. Anywhere else the empty string is no
  // boolean, and gets the 400 of any other string.
  it('take the empty string as true in the query string only', async () => {
    expect(await get('flag?flag')).toEqual({ status: 200, body: { flag: true } });
    expect(await get('flag?flag=')).toEqual({ status: 200, body: { flag: true } });
    expect(await get('switches?debug')).toEqual({ status: 200, body: { debug: true } });
    expect(await answer(fetch(`${server.url}/scalars/body-boolean`, jsonRequest({ value: '' })))).toEqual(
      invalid('value', 'boolean'),
    );
    expect(await answer(fetch(`${server.url}/scalars/header-flag`, { headers: { 'x-flag': '' } }))).toEqual(
      invalid('x-flag', 'boolean'),
    );
    expect(await answer(fetch(`${server.url}/scalars/cookie-flag`, { headers: { cookie: 'flag=' } }))).toEqual(
      invalid('flag', 'boolean'),
    );
    expect(await answer(fetch(`${server.url}/scalars/header-flag`, { headers: { 'x-flag': 'true' } }))).toEqual({
      status: 200,
      body: { flag: true },
    });
  });

  it('apply the same rules to the strings of a JSON body', async () => {
    const post = (path: string, value: unknown): Promise<{ status: number; body: unknown }> =>
      answer(fetch(`${server.url}/scalars/${path}`, jsonRequest({ value })));

    expect(await post('body-number', ' 30 ')).toEqual(invalid('value', 'number'));
    expect(await post('body-number', '0x1e')).toEqual(invalid('value', 'number'));
    expect(await post('body-date', '2026-12-16')).toEqual(invalid('value', 'date'));
    expect(await post('body-date', '2026-12-16T10:00:00-01:00')).toEqual({
      status: 200,
      body: { value: '2026-12-16T11:00:00.000Z' },
    });
  });
});

describe('parameters of one value on Express with the extended query parser', () => {
  const server = serve(() => {
    const app = express();
    app.set('query parser', 'extended');
    return useExpressServer(app, { controllers: [ScalarController] });
  });

  it('answer an object with a 400', async () => {
    expect(await answer(fetch(`${server.url}/scalars/limit?limit[$gt]=0`))).toEqual(invalid('limit', 'number'));
    expect(await answer(fetch(`${server.url}/scalars/role?role[$ne]=admin`))).toEqual(invalid('role', 'string'));
  });

  it('answer an object for a list, or in a list, with a 400', async () => {
    expect(await answer(fetch(`${server.url}/scalars/tags?tags[a]=1`))).toEqual(invalid('tags', 'array'));
    expect(await answer(fetch(`${server.url}/scalars/ids?ids[0][$gt]=1`))).toEqual(invalid('ids', 'number'));
    expect(await answer(fetch(`${server.url}/scalars/ids?ids[]=1&ids[]=2`))).toEqual({
      status: 200,
      body: { ids: [1, 2] },
    });
  });

  it('answer an object among the items of an untyped list with a 400', async () => {
    expect(await answer(fetch(`${server.url}/scalars/tags?tags[0][$ne]=x`))).toEqual(invalid('tags', 'array'));
    expect(await answer(fetch(`${server.url}/scalars/tags?tags[]=a&tags[1][0]=b`))).toEqual(invalid('tags', 'array'));
    expect(await answer(fetch(`${server.url}/scalars/tags?tags[]=a&tags[]=b`))).toEqual({
      status: 200,
      body: { tags: ['a', 'b'] },
    });
  });
});

describe('untyped lists on Koa with a query parser that makes objects', () => {
  const server = serve(() => {
    const app = new Koa();
    // As koa-qs does, the query becomes objects: here from the JSON of the `q` parameter.
    app.use((context, next) => {
      const query: unknown = JSON.parse(new URLSearchParams(context.querystring).get('q') ?? '{}');
      Object.defineProperty(context.request, 'query', { value: query });
      return next();
    });
    return useKoaServer(app, { controllers: [ScalarController] });
  });

  it('answer an object among the items with a 400', async () => {
    const query = (value: unknown): string => `q=${encodeURIComponent(JSON.stringify(value))}`;

    expect(await answer(fetch(`${server.url}/scalars/tags?${query({ tags: ['a', { $ne: 'x' }] })}`))).toEqual(
      invalid('tags', 'array'),
    );
    expect(await answer(fetch(`${server.url}/scalars/tags?${query({ tags: ['a', 'b'] })}`))).toEqual({
      status: 200,
      body: { tags: ['a', 'b'] },
    });
  });
});
