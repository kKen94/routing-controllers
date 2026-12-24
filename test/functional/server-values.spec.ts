import { Exclude, Expose, Type } from '@kken94/class-transformer';
import { IsInt, IsString, MaxLength, ValidateNested } from '@kken94/class-validator';
import type { Context, Next } from 'koa';
import { Body } from '../../src/decorators/body.decorator';
import { CookieParams } from '../../src/decorators/cookie-params.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { HeaderParams } from '../../src/decorators/header-params.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { QueryParams } from '../../src/decorators/query-params.decorator';
import { Session } from '../../src/decorators/session.decorator';
import { SessionParam } from '../../src/decorators/session-param.decorator';
import { State } from '../../src/decorators/state.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import { ParamConfigurationError } from '../../src/error/param-configuration-error';
import type { RoutingControllersOptions } from '../../src/index';
import { createKoaServer } from '../../src/koa';
import { SessionMiddleware } from '../fakes/global-options/session-middleware';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { recordParamTypes } from '../utilities/reflect-metadata';
import { jsonRequest } from '../utilities/requests';

// The values that the server, rather than the client, gives to parameters: the state of a Koa context and the
// session. They are not validated unless a parameter asks for it; validated, an instance that the application shares
// with other requests, such as a cached user, is never changed; and their 400s, as those of the headers and the
// cookies, never quote their values, which hold credentials and the data of the server.

/**
 * A user as an application caches it: the rules check its id, and the whitelist would delete the rest.
 */
class CachedUser {
  @IsInt()
  id: number;

  roles: string[];

  passwordHash: string;
}

/**
 * A class without rules, which forbidUnknownValues would reject if it were validated.
 */
class Preferences {
  theme: string;
}

class AppSession {
  @IsInt()
  visits: number;

  user: CachedUser;
}

/**
 * A visit, which a session holds as a plain object, with the instance of a cached user in it.
 */
class Visit {
  @IsString()
  @Expose({ name: 'landing_page' })
  landingPage: string;

  @Exclude({ toClassOnly: true })
  @IsInt()
  number: number;

  @ValidateNested()
  @Type(() => CachedUser)
  user: CachedUser;
}

function cachedUser(id: unknown = 1): CachedUser {
  return Object.assign(new CachedUser(), { id, roles: ['admin'], passwordHash: 'the-hash' });
}

// The options of the guide that refuse what the classes do not declare.
const STRICT: RoutingControllersOptions = { validation: { whitelist: true, forbidNonWhitelisted: true } };

describe('@State() on Koa', () => {
  const shared = cachedUser();
  const invalid = cachedUser('not a number');

  function setState(context: Context, next: Next): Promise<unknown> {
    context.state.user = context.path.endsWith('/invalid') ? invalid : shared;
    context.state.preferences = { theme: 'dark', font: 'serif' };
    return next();
  }

  @JsonController('/state')
  @UseBefore(setState)
  class StateController {
    @Get('/default')
    byDefault(@State('user') user: CachedUser, @State('preferences') preferences: Preferences): unknown {
      return { id: user.id, preferences };
    }

    @Get('/validated')
    validated(@State('user', { validate: true }) user: CachedUser): unknown {
      return { id: user.id, isShared: user === shared };
    }

    @Get('/validated/invalid')
    invalid(@State('user', { validate: true }) user: CachedUser): unknown {
      return { id: user.id };
    }

    @Get('/untyped')
    untyped(@State('user', { isArray: true }) users: unknown, @State('user') user: unknown): unknown {
      return { areUsers: Array.isArray(users) && users[0] === shared, isUser: user === shared };
    }
  }
  recordParamTypes(StateController.prototype, 'untyped');

  const server = serve(() => createKoaServer({ controllers: [StateController], ...STRICT }));

  it('is a list with the isArray option when the compiler records no type', async () => {
    const response = await fetch(`${server.url}/state/untyped`);

    expect([response.status, await response.json()]).toEqual([200, { areUsers: true, isUser: true }]);
  });

  it('is not validated by default, as the session is not', async () => {
    const response = await fetch(`${server.url}/state/default`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: 1, preferences: { theme: 'dark', font: 'serif' } });
  });

  it('is validated with the validate option, and an instance of the application is left as it is', async () => {
    const response = await fetch(`${server.url}/state/validated`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: 1, isShared: true });
    expect(shared).toEqual(cachedUser());
    expect(shared).toBeInstanceOf(CachedUser);
  });

  it('answers an invalid value with a 400 that does not quote it', async () => {
    const response = await fetch(`${server.url}/state/validated/invalid`);
    const body = (await response.json()) as { errors: object[] };

    expect(response.status).toBe(400);
    expect(body.errors).toEqual([
      { property: 'id', children: [], constraints: { isInt: 'id must be an integer number' } },
    ]);
    expect(JSON.stringify(body)).not.toContain('not a number');
    expect(invalid).toEqual(cachedUser('not a number'));
  });
});

// The state and the session hold the same values, some as a store that writes its sessions as JSON gives them back.
describe.each([
  ['the state of Koa', State, createKoaServer],
  ...drivers.map(([driver, create]) => [`the session on ${driver}`, SessionParam, create] as const),
] as const)('the strings and the lists of %s', (_place, Stored, create) => {
  const values = {
    name: 'Ada',
    json: '{"landing_page":"/a"}',
    since: '2026-12-24T00:00:00.000Z',
    day: new Date('2026-12-24T00:00:00.000Z'),
    visit: { landing_page: '/a' },
    visits: [{ landing_page: '/a' }, { landing_page: '/b' }],
  };

  class ValuesMiddleware {
    use(
      requestOrContext: { session?: unknown; state?: object },
      responseOrNext: unknown,
      next?: () => unknown,
    ): unknown {
      requestOrContext.session = values;
      if (requestOrContext.state !== undefined) Object.assign(requestOrContext.state, values);
      return next === undefined ? (responseOrNext as () => unknown)() : next();
    }
  }

  let received: unknown[] = [];

  @JsonController('/stored')
  @UseBefore(ValuesMiddleware)
  class StoredController {
    // The types of the first two are recorded as Object, which parses the strings of a client as JSON.
    @Get('/strings')
    strings(
      @Stored('name') name: string | undefined,
      @Stored('json') json: unknown,
      @Stored('json', { type: Visit }) text: unknown,
      @Stored('since') since: Date,
    ): unknown {
      received = [name, json, text, since];
      return {};
    }

    @Get('/lists')
    lists(
      @Stored('visits', { type: Visit, isArray: true }) visits: unknown,
      @Stored('visit', { type: Visit, isArray: true }) visit: unknown,
      @Stored('since', { type: Date, isArray: true }) since: unknown,
      @Stored('name', { type: Object, isArray: true }) name: unknown,
      @Stored('day', { type: Date, isArray: true }) day: unknown,
    ): unknown {
      received = [visits, visit, since, name, day];
      return {};
    }

    @Get('/declared')
    declared(
      @Stored('visit') visit: object[],
      @Stored('day') day: Date[],
      @Stored('visits') visits: object[],
    ): unknown {
      received = [visit, day, visits];
      return {};
    }
  }

  const server = serve(() => create({ controllers: [StoredController] }));

  it('are never read as JSON, and are converted only to the type of the parameter', async () => {
    const response = await fetch(`${server.url}/stored/strings`);

    expect(response.status).toBe(200);
    expect(received).toEqual(['Ada', values.json, values.json, values.day]);
  });

  it('are lists of instances, or of one value, with the isArray option', async () => {
    const visit = (landingPage: string): Visit => Object.assign(new Visit(), { landingPage });
    const response = await fetch(`${server.url}/stored/lists`);

    expect(response.status).toBe(200);
    expect(received).toEqual([[visit('/a'), visit('/b')], [visit('/a')], [values.day], ['Ada'], [values.day]]);
    expect(received.slice(0, 2).flat()).toEqual([expect.any(Visit), expect.any(Visit), expect.any(Visit)]);
  });

  it('are the lists that the types declare, of one value too', async () => {
    const response = await fetch(`${server.url}/stored/declared`);

    expect(response.status).toBe(200);
    expect(received).toEqual([[values.visit], [values.day], values.visits]);
  });
});

describe.each(drivers)('a validated session on %s', (_driver, create) => {
  const session = Object.assign(new AppSession(), { visits: 2, user: cachedUser() });
  const invalid = Object.assign(new AppSession(), { visits: 'many', user: cachedUser('not a number') });

  // As a session store that keeps its objects in memory: every request receives the same instances.
  class SharedSessionMiddleware {
    use(requestOrContext: { session?: unknown; path: string }, responseOrNext: unknown, next?: () => unknown): unknown {
      requestOrContext.session = requestOrContext.path.startsWith('/session/invalid/') ? invalid : session;
      return next === undefined ? (responseOrNext as () => unknown)() : next();
    }
  }

  // A session has fields of its own, which the whitelist strips and forbidNonWhitelisted would refuse: a validated
  // @Session() lets them through, as the startup check requires.
  @JsonController('/session')
  @UseBefore(SharedSessionMiddleware)
  class SessionController {
    @Get('/whole')
    whole(@Session({ validate: { forbidNonWhitelisted: false } }) value: AppSession): unknown {
      return { visits: value.visits, isShared: value === session };
    }

    @Get('/user')
    user(@SessionParam('user', { validate: true }) user: CachedUser): unknown {
      return { id: user.id, isShared: user === session.user };
    }

    @Get('/invalid/default')
    byDefault(@Session() value: AppSession, @SessionParam('user') user: CachedUser): unknown {
      return { visits: value.visits, id: user.id };
    }

    @Get('/invalid/whole')
    invalidWhole(@Session({ validate: { forbidNonWhitelisted: false } }) value: AppSession): unknown {
      return { visits: value.visits };
    }

    @Get('/invalid/user')
    invalidUser(@SessionParam('user', { validate: true }) user: CachedUser): unknown {
      return { id: user.id };
    }
  }

  const server = serve(() => create({ controllers: [SessionController], ...STRICT }));

  it('is not validated without the option', async () => {
    const response = await fetch(`${server.url}/session/invalid/default`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ visits: 'many', id: 'not a number' });
  });

  it('leaves an instance of the session as it is', async () => {
    const response = await fetch(`${server.url}/session/whole`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ visits: 2, isShared: true });
    expect(session).toEqual(Object.assign(new AppSession(), { visits: 2, user: cachedUser() }));
  });

  it('leaves an instance of a property of the session as it is', async () => {
    const response = await fetch(`${server.url}/session/user`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: 1, isShared: true });
    expect(session.user).toEqual(cachedUser());
  });

  it.each([
    [
      '/session/invalid/whole',
      { property: 'visits', children: [], constraints: { isInt: 'visits must be an integer number' } },
    ],
    ['/session/invalid/user', { property: 'id', children: [], constraints: { isInt: 'id must be an integer number' } }],
  ])('answers an invalid value at %s with a 400 that does not quote it', async (path, error) => {
    const response = await fetch(`${server.url}${path}`);

    expect(response.status).toBe(400);
    expect(((await response.json()) as { errors: object[] }).errors).toEqual([error]);
  });
});

describe.each(drivers)('a validated value that holds a cached instance on %s', (_driver, create) => {
  const user = cachedUser();
  const visits = {
    plain: { landing_page: '/', user },
    // An instance that the application made: its properties have the names of the class.
    instance: Object.assign(new Visit(), { landingPage: '/', number: 1, user }),
    broken: Object.assign(new Visit(), { landingPage: 1, number: 'one', user }),
  };

  class VisitsMiddleware {
    use(requestOrContext: { session?: unknown }, responseOrNext: unknown, next?: () => unknown): unknown {
      requestOrContext.session = visits;
      return next === undefined ? (responseOrNext as () => unknown)() : next();
    }
  }

  @JsonController('/visits')
  @UseBefore(VisitsMiddleware)
  class VisitController {
    @Get('/plain')
    plain(@SessionParam('plain', { validate: true }) visit: Visit): unknown {
      return { isVisit: visit instanceof Visit, isUser: visit.user instanceof CachedUser, id: visit.user.id };
    }

    @Get('/instance')
    instance(@SessionParam('instance', { validate: true }) visit: Visit): unknown {
      return { isShared: visit === visits.instance, isSharedUser: visit.user === user };
    }

    @Get('/broken')
    broken(@SessionParam('broken', { validate: true }) visit: Visit): unknown {
      return visit;
    }
  }

  const server = serve(() => create({ controllers: [VisitController], validation: { whitelist: true } }));

  it('leaves the instance as it is, though the whitelist takes properties from the one that is validated', async () => {
    const response = await fetch(`${server.url}/visits/plain`);

    expect(await response.json()).toEqual({ isVisit: true, isUser: true, id: 1 });
    expect(user).toEqual(cachedUser());
  });

  it('leaves what is in an instance of the application, too', async () => {
    const response = await fetch(`${server.url}/visits/instance`);

    expect(await response.json()).toEqual({ isShared: true, isSharedUser: true });
    expect(user).toEqual(cachedUser());
  });

  it('names the properties of an instance as its class does, and runs the rules of all of them', async () => {
    const response = await fetch(`${server.url}/visits/broken`);

    expect(response.status).toBe(400);
    expect(
      ((await response.json()) as { errors: { property: string }[] }).errors.map(({ property }) => property),
    ).toEqual(['landingPage', 'number']);
  });
});

class Cart {
  @IsInt()
  items: number;
}

// The sessions of express-session and koa-session have fields of their own, such as cookie and isNew, which no class of
// the application declares: with forbidNonWhitelisted every request would get a 400. Such a parameter stops the server
// at startup, and with `forbidNonWhitelisted: false` the whitelist strips those fields from the instance it builds.
describe.each(drivers)('a validated session of the session middleware on %s', (driver, create) => {
  @JsonController('/cart')
  @UseBefore(SessionMiddleware)
  class CartController {
    @Get('/fill')
    fill(@Session() session: Record<string, unknown>): unknown {
      session.items = 2;
      return { fields: Object.keys(session) };
    }

    @Get('/')
    cart(@Session({ validate: { forbidNonWhitelisted: false } }) cart: Cart): unknown {
      return { isCart: cart instanceof Cart, fields: { ...cart } };
    }
  }

  @JsonController('/forbidding')
  @UseBefore(SessionMiddleware)
  class ForbiddingController {
    @Get('/')
    cart(@Session({ validate: true }) cart: Cart): unknown {
      return cart;
    }
  }

  it('stops the server at startup when the class forbids the fields it does not declare, naming the fix', () => {
    let error: unknown;
    try {
      create({ controllers: [ForbiddingController], ...STRICT });
    } catch (thrown) {
      error = thrown;
    }

    expect(error).toBeInstanceOf(ParamConfigurationError);
    expect((error as ParamConfigurationError).problems).toEqual([
      {
        className: 'ForbiddingController',
        method: 'cart',
        index: 0,
        decorator: '@Session()',
        message:
          'Cart declares only some of the fields of the session, and every session has others of its own, such as ' +
          'cookie with express-session and isNew with koa-session: with `forbidNonWhitelisted` such requests would ' +
          'get a 400. Set `validate: { forbidNonWhitelisted: false }` on the parameter, so that the others are ' +
          'stripped instead.',
      },
    ]);
  });

  describe('with `forbidNonWhitelisted: false` on the parameter', () => {
    const server = serve(() => create({ controllers: [CartController], ...STRICT }));

    it('validates the fields of the class, and strips those of the session', async () => {
      const fill = await fetch(`${server.url}/cart/fill`);
      const { fields } = (await fill.json()) as { fields: string[] };
      expect(fields).toEqual(expect.arrayContaining(['items', driver === 'express' ? 'cookie' : 'isNew']));
      const cookie = fill.headers
        .getSetCookie()
        .map(value => value.split(';')[0])
        .join('; ');

      const response = await fetch(`${server.url}/cart`, { headers: { cookie } });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ isCart: true, fields: { items: 2 } });
    });
  });
});

class Credentials {
  @MaxLength(5)
  authorization: string;
}

class SessionCookie {
  @MaxLength(5)
  sid: string;
}

class Payload {
  @MaxLength(5)
  name: string;
}

describe.each(drivers)('the values in the 400 of a parameter on %s', (_driver, create) => {
  const secret = 'Bearer the-secret-token';

  @JsonController('/values')
  class ValuesController {
    @Get('/headers')
    headers(@HeaderParams() headers: Credentials): unknown {
      return { length: headers.authorization.length };
    }

    @Get('/headers-with-values')
    headersWithValues(@HeaderParams({ validate: { validationError: { value: true } } }) headers: Credentials): unknown {
      return { length: headers.authorization.length };
    }

    @Get('/cookies')
    cookies(@CookieParams() cookies: SessionCookie): unknown {
      return { length: cookies.sid.length };
    }

    @Get('/query')
    query(@QueryParams() query: Payload): unknown {
      return query;
    }

    @Post('/body')
    body(@Body() body: Payload): unknown {
      return body;
    }
  }

  // The values that the server would quote everywhere: the parameters of the credentials still leave them out.
  const server = serve(() =>
    create({ controllers: [ValuesController], validation: { validationError: { value: true } } }),
  );

  async function errorsOf(response: Promise<Response>): Promise<object[]> {
    const received = await response;
    expect(received.status).toBe(400);
    return ((await received.json()) as { errors: object[] }).errors;
  }

  it('leaves out the value of a header', async () => {
    const errors = await errorsOf(fetch(`${server.url}/values/headers`, { headers: { authorization: secret } }));

    expect(errors).toEqual([
      {
        property: 'authorization',
        children: [],
        constraints: { maxLength: 'authorization must be shorter than or equal to 5 characters' },
      },
    ]);
  });

  it('gives the value of a header back with the validate option of the parameter', async () => {
    const errors = await errorsOf(
      fetch(`${server.url}/values/headers-with-values`, { headers: { authorization: secret } }),
    );

    expect(errors).toMatchObject([{ property: 'authorization', value: secret }]);
  });

  it('leaves out the value of a cookie', async () => {
    const errors = await errorsOf(fetch(`${server.url}/values/cookies`, { headers: { cookie: 'sid=the-session-id' } }));

    expect(errors).toEqual([
      {
        property: 'sid',
        children: [],
        constraints: { maxLength: 'sid must be shorter than or equal to 5 characters' },
      },
    ]);
  });

  it('keeps the values of the query and of the body, which the client typed', async () => {
    expect(await errorsOf(fetch(`${server.url}/values/query?name=too-long`))).toMatchObject([
      { property: 'name', value: 'too-long' },
    ]);
    expect(await errorsOf(fetch(`${server.url}/values/body`, jsonRequest({ name: 'too-long' })))).toMatchObject([
      { property: 'name', value: 'too-long' },
    ]);
  });
});

class OrderLine {
  @IsInt()
  quantity: number;

  note: string;
}

// The target of an error is the object that was validated, whole: for the headers, the cookies, the session and the
// state, it holds the same credentials and data of the server as the values, and is left out with them.
describe.each(drivers)('the targets in the 400 of a parameter on %s', (_driver, create) => {
  const secret = 'Bearer the-secret-token';
  const session = Object.assign(new AppSession(), {
    visits: 'many',
    user: cachedUser('not a number'),
    lines: [Object.assign(new OrderLine(), { quantity: 'many', note: 'the-note-of-the-line' })],
  });

  // As a session store that keeps its objects in memory: every request receives the same instances.
  class SharedSessionMiddleware {
    use(requestOrContext: { session?: unknown }, responseOrNext: unknown, next?: () => unknown): unknown {
      requestOrContext.session = session;
      return next === undefined ? (responseOrNext as () => unknown)() : next();
    }
  }

  @JsonController('/targets')
  @UseBefore(SharedSessionMiddleware)
  class TargetsController {
    @Get('/headers')
    headers(@HeaderParams() headers: Credentials): unknown {
      return { length: headers.authorization.length };
    }

    @Get('/headers-with-targets')
    headersWithTargets(
      @HeaderParams({ validate: { validationError: { target: true } } }) headers: Credentials,
    ): unknown {
      return { length: headers.authorization.length };
    }

    @Get('/cookies')
    cookies(@CookieParams() cookies: SessionCookie): unknown {
      return { length: cookies.sid.length };
    }

    @Get('/session')
    whole(@Session({ validate: true }) value: AppSession): unknown {
      return { visits: value.visits };
    }

    @Get('/session-user')
    user(@SessionParam('user', { validate: true }) user: CachedUser): unknown {
      return { id: user.id };
    }

    @Get('/session-lines')
    lines(@SessionParam('lines', { validate: true, type: OrderLine }) lines: OrderLine[]): unknown {
      return { count: lines.length };
    }

    @Post('/body')
    body(@Body() body: Payload): unknown {
      return body;
    }
  }

  // The options that would quote everything: the targets of every error, and their values.
  const server = serve(() =>
    create({ controllers: [TargetsController], validation: { validationError: { target: true, value: true } } }),
  );

  async function errorsOf(path: string, init?: RequestInit): Promise<object[]> {
    const received = await fetch(`${server.url}/targets${path}`, init);
    expect(received.status).toBe(400);
    return ((await received.json()) as { errors: object[] }).errors;
  }

  it('leaves out the targets of the headers and of the cookies', async () => {
    const headers = await errorsOf('/headers', { headers: { authorization: secret, cookie: 'sid=the-session-id' } });
    const cookies = await errorsOf('/cookies', { headers: { authorization: secret, cookie: 'sid=the-session-id' } });

    expect(headers).toEqual([
      {
        property: 'authorization',
        children: [],
        constraints: { maxLength: 'authorization must be shorter than or equal to 5 characters' },
      },
    ]);
    expect(cookies).toEqual([
      {
        property: 'sid',
        children: [],
        constraints: { maxLength: 'sid must be shorter than or equal to 5 characters' },
      },
    ]);
  });

  it.each(['/session', '/session-user', '/session-lines'])(
    'leaves out the targets of the session, and of its items, at %s',
    async path => {
      const text = JSON.stringify(await errorsOf(path));

      expect(text).not.toContain('"target"');
      expect(text).not.toContain('"value"');
      expect(text).not.toContain('the-hash');
      expect(text).not.toContain('the-note-of-the-line');
    },
  );

  it('gives the target of the headers back with the validate option of the parameter', async () => {
    const errors = await errorsOf('/headers-with-targets', { headers: { authorization: secret } });

    expect(errors).toMatchObject([{ property: 'authorization', target: { authorization: secret } }]);
    expect(errors[0]).not.toHaveProperty('value');
  });

  it('keeps the target of the body, which the client sent', async () => {
    expect(await errorsOf('/body', jsonRequest({ name: 'too-long' }))).toMatchObject([
      { property: 'name', target: { name: 'too-long' }, value: 'too-long' },
    ]);
  });
});

describe('the target in the 400 of a validated state on Koa', () => {
  function setState(context: Context, next: Next): Promise<unknown> {
    context.state.user = cachedUser('not a number');
    return next();
  }

  @JsonController('/state-target')
  @UseBefore(setState)
  class StateTargetController {
    @Get('/')
    user(@State('user', { validate: true }) user: CachedUser): unknown {
      return { id: user.id };
    }
  }

  const server = serve(() =>
    createKoaServer({
      controllers: [StateTargetController],
      validation: { validationError: { target: true, value: true } },
    }),
  );

  it('leaves out the target, which holds the data of the server', async () => {
    const response = await fetch(`${server.url}/state-target`);
    const body = (await response.json()) as { errors: object[] };

    expect(response.status).toBe(400);
    expect(body.errors).toEqual([
      { property: 'id', children: [], constraints: { isInt: 'id must be an integer number' } },
    ]);
    expect(JSON.stringify(body)).not.toContain('the-hash');
  });
});
