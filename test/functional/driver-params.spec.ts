import type { Context, Next } from 'koa';
import { Controller } from '../../src/decorators/controller.decorator';
import { CookieParam } from '../../src/decorators/cookie-param.decorator';
import { CookieParams } from '../../src/decorators/cookie-params.decorator';
import { createParamDecorator } from '../../src/decorators/create-param-decorator.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { HeaderParam } from '../../src/decorators/header-param.decorator';
import { HeaderParams } from '../../src/decorators/header-params.decorator';
import { HttpCode } from '../../src/decorators/http-code.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { OnNull } from '../../src/decorators/on-null.decorator';
import { OnUndefined } from '../../src/decorators/on-undefined.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { Params } from '../../src/decorators/params.decorator';
import { Session } from '../../src/decorators/session.decorator';
import { SessionParam } from '../../src/decorators/session-param.decorator';
import { State } from '../../src/decorators/state.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import { HttpError } from '../../src/http-error/http-error';
import { createKoaServer } from '../../src/koa';
import { SessionMiddleware } from '../fakes/global-options/session-middleware';
import { drivers } from '../utilities/drivers';
import { Listening, listen } from '../utilities/listen';
import { problem } from '../utilities/problems';

// The values both drivers give to the parameters, and the status codes of the results, so that the Koa driver is
// tested as the Express one is.

class GoneError extends HttpError {
  constructor() {
    super(410, 'Gone for good');
  }
}

// Custom decorators whose value is required (#560): one gives its value at once, one through a promise.
const RequiredUser = createParamDecorator({
  required: true,
  value: action => (action.request as { headers: Record<string, string | undefined> }).headers['x-user'],
});
const RequiredLaterUser = createParamDecorator({
  required: true,
  value: action =>
    Promise.resolve((action.request as { headers: Record<string, string | undefined> }).headers['x-user']),
});

@JsonController('/values')
class ValueController {
  @Get('/custom')
  custom(@RequiredUser user: string): unknown {
    return { user };
  }

  @Get('/custom-later')
  customLater(@RequiredLaterUser user: string): unknown {
    return { user };
  }

  @Get('/param/:id')
  param(@Param('id') id: number): unknown {
    return { id };
  }

  @Get('/params/:first/:second')
  params(@Params() params: Record<string, string>): unknown {
    return { ...params };
  }

  @Get('/header')
  header(@HeaderParam('X-Token') token: string): unknown {
    return { token };
  }

  @Get('/headers')
  headers(@HeaderParams() headers: Record<string, string>): unknown {
    return { token: headers['x-token'] };
  }

  @Get('/cookie')
  cookie(@CookieParam('flavour', { required: false }) flavour: string): unknown {
    return { flavour: flavour ?? null };
  }

  @Get('/cookies')
  cookies(@CookieParams({ required: false }) cookies: Record<string, string>): unknown {
    return { ...cookies };
  }
}

@JsonController('/results')
class ResultController {
  @Get('/undefined')
  @OnUndefined(204)
  undefinedResult(): undefined {
    return undefined;
  }

  @Get('/undefined-error')
  @OnUndefined(GoneError)
  undefinedError(): undefined {
    return undefined;
  }

  @Get('/null')
  nullResult(): null {
    return null;
  }

  @Get('/null-code')
  @OnNull(205)
  nullCode(): null {
    return null;
  }

  @Get('/null-error')
  @OnNull(GoneError)
  nullError(): null {
    return null;
  }

  @Get('/created')
  @HttpCode(201)
  created(): unknown {
    return { created: true };
  }

  @Get('/not-found')
  notFound(): undefined {
    return undefined;
  }
}

@Controller('/session')
@UseBefore(SessionMiddleware)
class SessionController {
  @Get('/set')
  set(@Session() session: Record<string, unknown>): string {
    session.views = 3;
    return 'set';
  }

  @Get('/get')
  get(@SessionParam('views') views: number): string {
    return `views: ${String(views)}`;
  }
}

@Controller('/no-session')
class NoSessionController {
  @Get('/')
  get(@SessionParam('views') views: number): string {
    return `views: ${String(views)}`;
  }
}

describe.each(drivers)('parameters and results on %s', (_driver, create) => {
  let server: Listening;

  beforeAll(async () => {
    server = await listen(create({ controllers: [ValueController, ResultController, SessionController] }));
  });

  afterAll(() => server.close());

  async function json(path: string, headers: Record<string, string> = {}): Promise<unknown> {
    return (await fetch(`${server.url}${path}`, { headers })).json();
  }

  it('reads route parameters', async () => {
    expect(await json('/values/param/42')).toEqual({ id: 42 });
    expect(await json('/values/params/a/b')).toEqual({ first: 'a', second: 'b' });
  });

  it('reads headers by their name in any case', async () => {
    expect(await json('/values/header', { 'x-token': 'secret' })).toEqual({ token: 'secret' });
    expect(await json('/values/headers', { 'X-Token': 'secret' })).toEqual({ token: 'secret' });
  });

  it.each(['/values/custom', '/values/custom-later'])(
    'answers a missing value of a required custom decorator with a 400, at %s',
    async path => {
      const missing = await fetch(`${server.url}${path}`);
      expect(missing.status).toBe(400);
      // A custom decorator has no name: the message names the parameter by its position.
      expect(await missing.json()).toEqual(problem(400, 'ParamRequiredError', 'Parameter 0 is required.'));
      expect(await json(path, { 'x-user': 'ada' })).toEqual({ user: 'ada' });
    },
  );

  it('reads cookies, and gives none without a cookie header', async () => {
    expect(await json('/values/cookie', { cookie: 'flavour=lemon%20tart; size=big' })).toEqual({
      flavour: 'lemon tart',
    });
    expect(await json('/values/cookies', { cookie: 'flavour=lemon; size=big' })).toEqual({
      flavour: 'lemon',
      size: 'big',
    });
    expect(await json('/values/cookie')).toEqual({ flavour: null });
    expect(await json('/values/cookies')).toEqual({});
  });

  it('gives the status codes of the results', async () => {
    expect((await fetch(`${server.url}/results/undefined`)).status).toBe(204);
    expect((await fetch(`${server.url}/results/undefined-error`)).status).toBe(410);
    expect((await fetch(`${server.url}/results/null`)).status).toBe(204);
    expect((await fetch(`${server.url}/results/null-code`)).status).toBe(205);
    expect((await fetch(`${server.url}/results/null-error`)).status).toBe(410);
    expect((await fetch(`${server.url}/results/not-found`)).status).toBe(404);
    const created = await fetch(`${server.url}/results/created`);
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ created: true });
  });

  it('reads the session a middleware set', async () => {
    const set = await fetch(`${server.url}/session/set`);
    expect(await set.text()).toBe('set');
    const cookie = set.headers
      .getSetCookie()
      .map(value => value.split(';')[0])
      .join('; ');
    expect(await (await fetch(`${server.url}/session/get`, { headers: { cookie } })).text()).toBe('views: 3');
  });

  it('answers @SessionParam() without a session middleware as a fault of the server', async () => {
    // A server of its own: koa-session gives every context of its application a session.
    const own = await listen(create({ controllers: [NoSessionController] }));
    try {
      expect((await fetch(`${own.url}/no-session`)).status).toBe(500);
    } finally {
      await own.close();
    }
  });
});

describe('@State() on Koa', () => {
  let server: Listening;

  afterAll(() => server.close());

  it('reads the state, whole or by name', async () => {
    function setState(context: Context, next: Next): Promise<unknown> {
      context.state.user = 'Ada';
      return next();
    }

    @JsonController('/state')
    @UseBefore(setState)
    class StateController {
      @Get('/named')
      named(@State('user') user: string): unknown {
        return { user };
      }

      @Get('/whole')
      whole(@State() state: Record<string, unknown>): unknown {
        return { ...state };
      }
    }

    server = await listen(createKoaServer({ controllers: [StateController] }));
    expect(await (await fetch(`${server.url}/state/named`)).json()).toEqual({ user: 'Ada' });
    expect(await (await fetch(`${server.url}/state/whole`)).json()).toEqual({ user: 'Ada' });
  });
});
