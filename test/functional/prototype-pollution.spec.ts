import { IsOptional, IsString } from '@kken94/class-validator';
import { Body } from '../../src/decorators/body.decorator';
import { CookieParams } from '../../src/decorators/cookie-params.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { QueryParam } from '../../src/decorators/query-param.decorator';
import { QueryParams } from '../../src/decorators/query-params.decorator';
import { drivers } from '../utilities/drivers';
import { Listening, listen } from '../utilities/listen';
import { problem } from '../utilities/problems';

// The keys of the request that name prototypes, in the query, in a JSON parameter,
// in a JSON body and in cookies, never reach Object.prototype, and never fail the request.

class Filter {
  @IsOptional()
  @IsString()
  a?: string;
}

@JsonController('/pollution')
class PollutionController {
  @Get('/query')
  query(@QueryParams() query: Filter): unknown {
    return { keys: Object.keys(query), isFilter: query instanceof Filter };
  }

  @Get('/json')
  json(@QueryParam('filter') filter: Filter): unknown {
    return { a: filter.a, isFilter: filter instanceof Filter };
  }

  @Post('/body')
  body(@Body() body: Filter): unknown {
    return { a: body.a, isFilter: body instanceof Filter };
  }

  @Get('/cookies')
  cookies(@CookieParams() cookies: Record<string, string>): unknown {
    return { keys: Object.keys(cookies) };
  }
}

const POLLUTED = ['polluted', 'polluted2', 'polluted3', 'polluted4', 'polluted5', 'polluted6'];

/**
 * Checks that no key of the requests reached the prototype of plain objects.
 */
function expectNoPollution(): void {
  expect(POLLUTED.filter(key => key in {})).toEqual([]);
}

const JSON_BODY_ANSWERS: Record<string, [number, unknown]> = {
  express: [200, { a: 'z', isFilter: true }],
  koa: [400, problem(400, 'BadRequestError', 'The request body cannot be parsed.')],
};

describe.each(drivers)('prototype pollution on %s', (driver, create) => {
  let server: Listening;

  beforeAll(async () => {
    // Unknown keys are let through, so that only the parsing of the keys is tested, not the whitelist.
    server = await listen(create({ controllers: [PollutionController], validation: { forbidUnknownValues: false } }));
  });

  afterAll(() => server.close());

  it('keeps __proto__ and constructor keys of the query out of the prototype', async () => {
    const response = await fetch(
      `${server.url}/pollution/query?__proto__[polluted]=1&constructor[prototype][polluted2]=2&a=x`,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ isFilter: true });
    expectNoPollution();
  });

  it('keeps __proto__ keys of a JSON parameter out of the prototype', async () => {
    const filter = encodeURIComponent('{"__proto__":{"polluted3":1},"a":"y"}');

    const response = await fetch(`${server.url}/pollution/json?filter=${filter}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ a: 'y', isFilter: true });
    expectNoPollution();
  });

  it('keeps __proto__ and constructor keys of a JSON body out of the prototype', async () => {
    const response = await fetch(`${server.url}/pollution/body`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"__proto__":{"polluted4":1},"constructor":{"prototype":{"polluted5":1}},"a":"z"}',
    });

    // body-parser keeps such keys as plain keys, which the instance never gets; the parser of @koa/bodyparser refuses
    // the body, a fault of the client.
    expect([response.status, await response.json()]).toEqual(JSON_BODY_ANSWERS[driver]);
    expectNoPollution();
  });

  it('answers a body with a constructor key', async () => {
    const response = await fetch(`${server.url}/pollution/body`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"constructor":"y","a":"z"}',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ a: 'z', isFilter: true });
    expectNoPollution();
  });

  it('keeps __proto__ and constructor cookies out of the prototype', async () => {
    const response = await fetch(`${server.url}/pollution/cookies`, {
      headers: { cookie: '__proto__=polluted6; constructor=y; a=b' },
    });

    expect(response.status).toBe(200);
    expect(((await response.json()) as { keys: string[] }).keys).toContain('a');
    expectNoPollution();
  });
});
