import { BodyParam } from '../../src/decorators/body-param.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { HeaderParam } from '../../src/decorators/header-param.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { QueryParam } from '../../src/decorators/query-param.decorator';
import { SessionParam } from '../../src/decorators/session-param.decorator';
import { State } from '../../src/decorators/state.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import type { AnyClass, RoutingControllersOptions } from '../../src/index';
import { createExpressServer } from '../../src/express';
import { createKoaServer } from '../../src/koa';
import { SessionMiddleware } from '../fakes/global-options/session-middleware';
import type { Listenable } from '../utilities/listen';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';
import { problem } from '../utilities/problems';

// A named parameter reads an own key of the object of the request. A name that the prototype of the object answers,
// such as constructor or toString of a JSON body, of the headers, of an extended query or of the state, or a method of
// a session such as regenerate, is no value that the client sent: a required parameter with such a name is missing,
// rather than given a function of the server.

const NAMES = ['constructor', 'toString', 'valueOf', 'hasOwnProperty'];

/**
 * A method that the sessions of express-session and of koa-session both take from their prototype.
 */
const SESSION_METHODS = ['regenerate'];

/**
 * A controller whose parameters all read the given name.
 */
function controllerOf(name: string): AnyClass {
  @JsonController(`/${name}`)
  class NamedController {
    @Post('/body')
    body(@BodyParam(name, { required: true }) value: string): unknown {
      return { value };
    }

    @Post('/optional-body')
    optionalBody(@BodyParam(name) value: string): unknown {
      return { value: value ?? null };
    }

    @Get('/header')
    header(@HeaderParam(name, { required: true }) value: string): unknown {
      return { value };
    }

    @Get('/query')
    query(@QueryParam(name, { required: true }) value: string): unknown {
      return { value };
    }

    @Get('/session')
    @UseBefore(SessionMiddleware)
    session(@SessionParam(name, { required: true }) value: string): unknown {
      return { value };
    }
  }
  return NamedController;
}

const CONTROLLERS = [...NAMES, ...SESSION_METHODS].map(controllerOf);

// Express parses the query with the extended parser here: its objects have a prototype, as JSON bodies have.
const SERVERS: [string, (options: RoutingControllersOptions) => Listenable][] = [
  ['express', options => createExpressServer(options).set('query parser', 'extended')],
  ['koa', options => createKoaServer(options)],
];

describe.each(SERVERS)('the names that a prototype answers on %s', (_driver, create) => {
  const server = serve(() => create({ controllers: CONTROLLERS }));

  /**
   * The status and the JSON body of a response.
   */
  async function answer(response: Promise<Response>): Promise<{ status: number; body: unknown }> {
    const received = await response;
    return { status: received.status, body: await received.json() };
  }

  /**
   * The answer to a request without a required parameter.
   */
  function missing(label: string): { status: number; body: unknown } {
    return { status: 400, body: problem(400, 'ParamRequiredError', `${label} is required.`) };
  }

  it.each(NAMES)('answers a required body parameter %s that the body does not have with a 400', async name => {
    expect(await answer(fetch(`${server.url}/${name}/body`, jsonRequest({ other: 'x' })))).toEqual(
      missing(`Body parameter "${name}"`),
    );
  });

  it.each(NAMES)('gives an optional body parameter %s that the body does not have no value', async name => {
    const response = await fetch(`${server.url}/${name}/optional-body`, jsonRequest({ other: 'x' }));
    expect(await response.json()).toEqual({ value: null });
  });

  it.each(NAMES)('gives a body parameter %s that the body has its value', async name => {
    const response = await fetch(`${server.url}/${name}/body`, jsonRequest({ [name]: 'sent' }));
    expect(await response.json()).toEqual({ value: 'sent' });
  });

  it.each(NAMES)('answers a required header %s that the request does not have with a 400', async name => {
    expect(await answer(fetch(`${server.url}/${name}/header`))).toEqual(missing(`Header "${name}"`));
  });

  it.each(NAMES)('answers a required query parameter %s that the query does not have with a 400', async name => {
    expect(await answer(fetch(`${server.url}/${name}/query?other=x`))).toEqual(missing(`Query parameter "${name}"`));
  });

  it.each([...NAMES, ...SESSION_METHODS])(
    'answers a required session property %s that the session does not have with a 400',
    async name => {
      expect(await answer(fetch(`${server.url}/${name}/session`))).toEqual(missing(`Session property "${name}"`));
    },
  );
});

describe('the names that a prototype answers in the state on Koa', () => {
  @JsonController('/state')
  class StateController {
    @Get('/constructor')
    constructorOf(@State('constructor') value: unknown): unknown {
      return { value };
    }

    @Get('/to-string')
    toStringOf(@State('toString') value: unknown): unknown {
      return { value };
    }
  }

  const server = serve(() => createKoaServer({ controllers: [StateController] }));

  it.each([
    ['/state/constructor', 'constructor'],
    ['/state/to-string', 'toString'],
  ])('are missing from a state that does not have them, at %s', async (path, name) => {
    const response = await fetch(`${server.url}${path}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(problem(400, 'ParamRequiredError', `State "${name}" is required.`));
  });
});
