import { IsEmail } from '@kken94/class-validator';
import { z } from 'zod';
import {
  Body,
  BodyParam,
  CookieParam,
  Get,
  HeaderParam,
  JsonController,
  Param,
  ParamSchemaError,
  Post,
  QueryParam,
  QueryParams,
  Session,
  SessionParam,
  State,
  UseBefore,
} from '../../src';
import type { ErrorFormatter } from '../../src';
import { createKoaServer } from '../../src/koa';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { problem } from '../utilities/problems';
import { jsonRequest } from '../utilities/requests';
import { anything, standardSchema } from '../utilities/schemas';

// The schema option: a Standard Schema validator, of any library, validates the value of a parameter as the request
// has it, and the action receives its output. Neither the conversions of the server, nor class-transformer, nor
// class-validator touch such a value.

interface NewUser {
  name: string;
  role: string;
}

/**
 * A user: a name that is a string, and a role that is 'user' unless given. Other keys are dropped.
 */
const newUser = standardSchema<NewUser>(value => {
  const { name, role = 'user' } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  if (typeof name !== 'string') return { issues: [{ message: 'is not a string', path: ['name'] }] };
  if (typeof role !== 'string') return { issues: [{ message: 'is not a string', path: [{ key: 'role' }] }] };
  return { value: { name, role } };
});

/**
 * A positive whole number, from a string as z.coerce.number() reads one, and 10 when there is none.
 */
const limit = standardSchema<number>(value => {
  if (value === undefined) return { value: 10 };
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? { value: number } : { issues: [{ message: 'is no limit' }] };
});

/**
 * A secret, whose message quotes the value, as the messages of many libraries do.
 */
const apiKey = standardSchema<string>(value =>
  value === 'the-key' ? { value } : { issues: [{ message: `${String(value)} is not the key` }] },
);

/**
 * Issues whose paths have every kind of segment that the specification allows.
 */
const allPaths = standardSchema<never>(() => ({
  issues: [
    { message: 'a', path: ['items', 0, { key: 'name' }] },
    { message: 'b', path: [Symbol('secret')] },
    { message: 'c', path: [{ key: 7 }, 'a b'] },
    { message: 'd', path: ['items', 0, 'name'] },
    { message: 'e' },
  ],
}));

/**
 * Twelve issues, at twelve paths.
 */
const twelveIssues = standardSchema<never>(() => ({
  issues: Array.from({ length: 12 }, (_, index) => ({ message: 'is wrong', path: [`field${String(index)}`] })),
}));

/**
 * The calls of the validators, which the tests read.
 */
const received: unknown[] = [];

/**
 * A validator that records what it receives, and answers with a promise.
 */
const recording = standardSchema(
  value => {
    received.push(value);
    return { value };
  },
  { async: true },
);

const ZodUser = z.object({ email: z.email(), age: z.coerce.number().int().min(18) });

/**
 * A class whose rules the value would fail: class-validator never sees it.
 */
class StrictUser {
  @IsEmail()
  email: string;
}

/**
 * Gives the request a session, as a session middleware does.
 */
class SessionMiddleware {
  use(requestOrContext: { session?: unknown; path: string }, responseOrNext: unknown, next?: () => unknown): unknown {
    requestOrContext.session = { visits: requestOrContext.path.endsWith('/invalid') ? 'many' : 2 };
    return (next ?? (responseOrNext as () => unknown))();
  }
}

const visits = standardSchema<{ visits: number }>(value => {
  const count = (value as { visits?: unknown } | undefined)?.visits;
  return typeof count === 'number'
    ? { value: { visits: count } }
    : { issues: [{ message: `${String(count)}`, path: ['visits'] }] };
});

@JsonController('/schemas')
class SchemaController {
  @Post('/user')
  user(@Body({ schema: newUser }) user: NewUser): unknown {
    return user;
  }

  @Post('/async')
  async(@Body({ schema: recording }) body: unknown): unknown {
    return { body };
  }

  @Get('/limit')
  limit(@QueryParam('limit', { schema: limit }) value: number): unknown {
    return { value, type: typeof value };
  }

  @Get('/required')
  required(@QueryParam('limit', { schema: recording, required: true }) value: unknown): unknown {
    return { value };
  }

  @Get('/filter')
  filter(@QueryParam('filter', { schema: recording, parse: true }) filter: unknown): unknown {
    return { filter };
  }

  @Get('/query')
  query(@QueryParams({ schema: recording }) query: unknown): unknown {
    return { query };
  }

  @Get('/items/:id')
  item(@Param('id', { schema: limit }) id: number): unknown {
    return { id };
  }

  @Get('/key')
  key(@HeaderParam('x-api-key', { schema: apiKey }) key: string): unknown {
    return { key };
  }

  @Get('/theme')
  theme(@CookieParam('theme', { schema: recording }) theme: unknown): unknown {
    return { theme };
  }

  @Post('/email')
  email(@BodyParam('email', { schema: recording }) email: unknown): unknown {
    return { email };
  }

  @Post('/paths')
  paths(@Body({ schema: allPaths }) body: unknown): unknown {
    return body;
  }

  @Post('/many')
  many(@Body({ schema: twelveIssues }) body: unknown): unknown {
    return body;
  }

  @Post('/throws')
  throws(
    @Body({
      schema: standardSchema(() => {
        throw new Error('A bug of the schema.');
      }),
    })
    body: unknown,
  ): unknown {
    return body;
  }

  @Post('/untouched')
  untouched(@Body({ schema: anything() }) user: StrictUser): unknown {
    return { user, isInstance: user instanceof StrictUser };
  }

  @Post('/zod')
  zod(@Body({ schema: ZodUser }) user: z.infer<typeof ZodUser>): unknown {
    return user;
  }
}

@JsonController('/session')
@UseBefore(SessionMiddleware)
class SessionController {
  @Get('/whole')
  whole(@Session({ schema: visits }) session: { visits: number }): unknown {
    return session;
  }

  @Get('/invalid')
  invalid(@Session({ schema: visits }) session: unknown): unknown {
    return session;
  }

  @Get('/visits')
  visits(@SessionParam('visits', { schema: recording }) count: unknown): unknown {
    return { count };
  }
}

describe.each(drivers)('the schema option on %s', (_driver, create) => {
  const errors: unknown[] = [];
  const errorFormatter: ErrorFormatter = (error, _action, response) => {
    errors.push(error);
    return response;
  };
  const server = serve(() =>
    create({
      controllers: [SchemaController, SessionController],
      errorFormatter,
      validation: { whitelist: true, forbidNonWhitelisted: true },
    }),
  );

  beforeEach(() => {
    errors.length = 0;
    received.length = 0;
  });

  async function json(response: Promise<Response>): Promise<{ status: number; body: unknown }> {
    const answer = await response;
    return { status: answer.status, body: await answer.json() };
  }

  const get = (path: string, init?: RequestInit): Promise<{ status: number; body: unknown }> =>
    json(fetch(`${server.url}${path}`, init));
  const post = (path: string, body: unknown): Promise<{ status: number; body: unknown }> =>
    json(fetch(`${server.url}${path}`, jsonRequest(body)));

  it('gives the action the output of the schema', async () => {
    expect(await post('/schemas/user', { name: 'Ann', admin: true })).toEqual({
      status: 200,
      body: { name: 'Ann', role: 'user' },
    });
  });

  it('awaits a schema that answers with a promise', async () => {
    expect(await post('/schemas/async', { name: 'Ann' })).toEqual({ status: 200, body: { body: { name: 'Ann' } } });
  });

  it('gives the schema the strings of the request, which it converts', async () => {
    expect(await get('/schemas/limit?limit=20')).toEqual({ status: 200, body: { value: 20, type: 'number' } });
    expect(await get('/schemas/items/7')).toEqual({ status: 200, body: { id: 7 } });
    await get('/schemas/query?page=2&sort=name');
    expect(received).toEqual([{ page: '2', sort: 'name' }]);
  });

  it('runs the schema on a missing value, so that its default applies', async () => {
    expect(await get('/schemas/limit')).toEqual({ status: 200, body: { value: 10, type: 'number' } });
  });

  it('answers a missing required value with a 400 before the schema runs', async () => {
    expect(await get('/schemas/required')).toEqual({
      status: 400,
      body: problem(400, 'ParamRequiredError', 'Query parameter "limit" is required.'),
    });
    expect(received).toEqual([]);
  });

  it('parses the value as JSON before the schema, with parse: true', async () => {
    expect(await get(`/schemas/filter?filter=${encodeURIComponent('{"tag":"a"}')}`)).toEqual({
      status: 200,
      body: { filter: { tag: 'a' } },
    });
    expect((await get('/schemas/filter?filter=%7B')).status).toBe(400);
    expect(received).toEqual([{ tag: 'a' }]);
  });

  it('reads headers, cookies and body parameters', async () => {
    expect(await get('/schemas/key', { headers: { 'x-api-key': 'the-key' } })).toEqual({
      status: 200,
      body: { key: 'the-key' },
    });
    expect(await get('/schemas/theme', { headers: { cookie: 'theme=dark' } })).toEqual({
      status: 200,
      body: { theme: 'dark' },
    });
    expect(await post('/schemas/email', { email: 'ann@example.com' })).toEqual({
      status: 200,
      body: { email: 'ann@example.com' },
    });
  });

  it('answers a rejected value with problem details that list the issues', async () => {
    expect(await post('/schemas/user', { name: 5 })).toEqual({
      status: 400,
      body: problem(400, 'ParamSchemaError', 'Request body is invalid: name', {
        errors: [{ path: ['name'], message: 'is not a string' }],
      }),
    });
    expect(await get('/schemas/items/0')).toEqual({
      status: 400,
      body: problem(400, 'ParamSchemaError', 'Parameter "id" is invalid.', {
        errors: [{ path: [], message: 'is no limit' }],
        paramName: 'id',
      }),
    });
    expect(errors[0]).toBeInstanceOf(ParamSchemaError);
  });

  it('writes the segments of the paths of the issues as JSON holds them', async () => {
    expect(await post('/schemas/paths', {})).toEqual({
      status: 400,
      body: problem(400, 'ParamSchemaError', 'Request body is invalid: items[0].name, ["Symbol(secret)"], [7]["a b"]', {
        errors: [
          { path: ['items', 0, 'name'], message: 'a' },
          { path: ['Symbol(secret)'], message: 'b' },
          { path: [7, 'a b'], message: 'c' },
          { path: ['items', 0, 'name'], message: 'd' },
          { path: [], message: 'e' },
        ],
      }),
    });
  });

  it('lists ten paths in the detail, and how many more there are', async () => {
    const response = await post('/schemas/many', {});

    expect((response.body as { detail: string }).detail).toBe(
      'Request body is invalid: field0, field1, field2, field3, field4, field5, field6, field7, field8, field9 and 2 more',
    );
    expect((response.body as { errors: unknown[] }).errors).toHaveLength(12);
  });

  it('leaves out the messages of the issues of a header, which may quote it, and keeps them on the error', async () => {
    expect(await get('/schemas/key', { headers: { 'x-api-key': 'a-guess' } })).toEqual({
      status: 400,
      body: problem(400, 'ParamSchemaError', 'Header "x-api-key" is invalid.', {
        errors: [{ path: [], message: 'is invalid' }],
        paramName: 'x-api-key',
      }),
    });
    expect((errors[0] as ParamSchemaError).issues).toEqual([{ message: 'a-guess is not the key' }]);
  });

  it('answers a schema that throws with a 500', async () => {
    expect((await post('/schemas/throws', {})).status).toBe(500);
    expect((errors[0] as Error).message).toBe('A bug of the schema.');
  });

  it('applies neither class-transformer nor class-validator, nor the validation option of the server', async () => {
    expect(await post('/schemas/untouched', { email: 'not an email', extra: 1 })).toEqual({
      status: 200,
      body: { user: { email: 'not an email', extra: 1 }, isInstance: false },
    });
  });

  it('validates the session, whose messages it leaves out', async () => {
    expect(await get('/session/whole')).toEqual({ status: 200, body: { visits: 2 } });
    expect(await get('/session/visits')).toEqual({ status: 200, body: { count: 2 } });
    expect(await get('/session/invalid')).toEqual({
      status: 400,
      body: problem(400, 'ParamSchemaError', 'Session is invalid: visits', {
        errors: [{ path: ['visits'], message: 'is invalid' }],
      }),
    });
  });

  it('works with the validators of zod', async () => {
    expect(await post('/schemas/zod', { email: 'ann@example.com', age: '21' })).toEqual({
      status: 200,
      body: { email: 'ann@example.com', age: 21 },
    });
    const rejected = await post('/schemas/zod', { email: 'ann', age: 17 });
    expect(rejected).toMatchObject({
      status: 400,
      body: {
        detail: 'Request body is invalid: email, age',
        errors: [
          { path: ['email'], message: expect.any(String) as unknown },
          { path: ['age'], message: expect.any(String) as unknown },
        ],
      },
    });
  });
});

describe('the schema option of @State() on Koa', () => {
  const state = standardSchema<{ id: number }>(value =>
    typeof (value as { id?: unknown }).id === 'number'
      ? { value: { id: (value as { id: number }).id } }
      : { issues: [{ message: 'no id', path: ['id'] }] },
  );

  @JsonController('/state')
  @UseBefore((context: { state: Record<string, unknown>; path: string }, next: () => Promise<unknown>) => {
    context.state.user = context.path.endsWith('/invalid') ? { name: 'Ann' } : { id: 1, name: 'Ann' };
    return next();
  })
  class StateController {
    @Get('/valid')
    valid(@State('user', { schema: state }) user: unknown): unknown {
      return user;
    }

    @Get('/invalid')
    invalid(@State('user', { schema: state }) user: unknown): unknown {
      return user;
    }
  }

  const server = serve(() => createKoaServer({ controllers: [StateController] }));

  it('validates the state, whose messages it leaves out', async () => {
    const valid = await fetch(`${server.url}/state/valid`);
    expect(await valid.json()).toEqual({ id: 1 });
    const invalid = await fetch(`${server.url}/state/invalid`);
    expect({ status: invalid.status, body: await invalid.json() }).toEqual({
      status: 400,
      body: problem(400, 'ParamSchemaError', 'State "user" is invalid: id', {
        errors: [{ path: ['id'], message: 'is invalid' }],
        paramName: 'user',
      }),
    });
  });
});
