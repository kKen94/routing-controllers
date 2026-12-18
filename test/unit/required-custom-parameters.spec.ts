import { ActionParameterHandler } from '../../src/driver/action-parameter-handler';
import {
  AnyClass,
  AuthorizationRequiredError,
  Body,
  CookieParams,
  createParamDecorator,
  CurrentUser,
  Get,
  getMetadataArgsStorage,
  HeaderParams,
  JsonController,
  ParamMetadata,
  ParamRequiredError,
  Params,
  QueryParams,
  RoutingControllersOptions,
  Session,
  SessionParam,
  State,
  UploadedFiles,
} from '../../src';
import { ExpressDriver } from '../../src/express';
import { KoaDriver } from '../../src/koa';
import { defined } from '../utilities/defined';
import { actionsOf } from '../utilities/metadata';

// Based on #1559 by lfhwnqe (https://github.com/lfhwnqe), for issue #560 by prodigga (https://github.com/prodigga):
// `required` applies to the values of custom decorators, synchronous or asynchronous, and to every other parameter
// type, named or not.
describe('required custom parameters (#560)', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  function resolve(value: () => any, required: boolean = true) {
    const custom = createParamDecorator({ value, required });
    @JsonController()
    class Controller {
      @Get('/')
      get(@custom value: any) {
        return value;
      }
    }
    const param = defined(actionsOf(Controller)[0]?.params[0], 'The parameter');
    return new ActionParameterHandler(new ExpressDriver()).handle(
      { request: { method: 'GET', url: '/' }, response: {} },
      param,
    );
  }

  it.each([undefined, null, ''])('rejects a missing synchronous value: %p', async value => {
    await expect(resolve(() => value)).rejects.toBeInstanceOf(ParamRequiredError);
  });

  it.each([undefined, null, ''])('rejects a missing asynchronous value: %p', async value => {
    await expect(resolve(() => Promise.resolve(value))).rejects.toBeInstanceOf(ParamRequiredError);
  });

  it.each([0, false, { id: 1 }])('preserves a provided value: %p', async value => {
    await expect(resolve(() => value)).resolves.toBe(value);
    await expect(resolve(() => Promise.resolve(value))).resolves.toBe(value);
  });

  it('allows optional missing values and preserves factory rejections', async () => {
    await expect(resolve(() => undefined, false)).resolves.toBeUndefined();
    await expect(resolve(() => Promise.resolve(undefined), false)).resolves.toBeUndefined();
    const error = new Error('lookup failed');
    await expect(resolve(() => Promise.reject(error))).rejects.toBe(error);
  });

  it('names the parameter by its index in the message, since a custom decorator has no name', async () => {
    // The message names the parameter, never the request, whose URL can carry tokens.
    await expect(resolve(() => undefined)).rejects.toThrow(
      new ParamRequiredError({ type: 'custom-converter', index: 0 } as ParamMetadata),
    );
    await expect(resolve(() => undefined)).rejects.toThrow(/^Parameter 0 is required\.$/);
  });
});

describe('required parameters of every type (#12)', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  const request = { method: 'GET', url: '/things' };

  function paramOf(controller: AnyClass, options: RoutingControllersOptions = {}): ParamMetadata {
    return defined(actionsOf(controller, options)[0]?.params[0], 'The first parameter');
  }

  function handle(param: ParamMetadata, action: Record<string, unknown>, driver = new ExpressDriver()) {
    return new ActionParameterHandler(driver).handle(
      { response: {}, ...action, request: { ...request, ...(action.request as object) } },
      param,
    );
  }

  it('rejects an empty query string for a required @QueryParams()', async () => {
    @JsonController()
    class QueryController {
      @Get('/things')
      list(@QueryParams({ required: true }) query: Record<string, string>): unknown {
        return query;
      }
    }

    await expect(handle(paramOf(QueryController), { request: { query: {} } })).rejects.toThrow(
      new ParamRequiredError(paramOf(QueryController)),
    );
    await expect(handle(paramOf(QueryController), { request: { query: {} } })).rejects.toThrow(
      'Query string is required.',
    );
    await expect(handle(paramOf(QueryController), { request: { query: { q: 'a' } } })).resolves.toEqual({ q: 'a' });
  });

  it('rejects empty headers, cookies, route parameters and body when they are required', async () => {
    @JsonController()
    class CollectionController {
      @Get('/things')
      list(
        @HeaderParams({ required: true }) headers: Record<string, string>,
        @CookieParams({ required: true }) cookies: Record<string, string>,
        @Params({ required: true }) params: Record<string, string>,
        @Body({ required: true }) body: Record<string, string>,
      ): unknown[] {
        return [headers, cookies, params, body];
      }
    }
    const params = defined(actionsOf(CollectionController)[0], 'The action').params;
    const empty = { request: { headers: {}, params: {}, body: {} } };

    const messages = await Promise.all(
      params.map(param => handle(param, empty).catch((error: Error) => error.message)),
    );

    expect(messages).toEqual([
      'Request headers are required.',
      'Cookies are required.',
      'Route parameters are required.',
      'Request body is required.',
    ]);
  });

  it('rejects a missing session or session property, and accepts an empty session object', async () => {
    @JsonController()
    class SessionController {
      @Get('/things')
      list(@Session() session: unknown, @SessionParam('user', { required: true }) user: unknown): unknown[] {
        return [session, user];
      }
    }
    const { params } = defined(actionsOf(SessionController)[0], 'The action');
    const session = defined(params[0], 'The session parameter');
    const user = defined(params[1], 'The user parameter');

    await expect(handle(session, { request: {} })).rejects.toThrow('Session is required.');
    await expect(handle(session, { request: { session: {} } })).resolves.toEqual({});
    await expect(handle(user, { request: { session: {} } })).rejects.toThrow('Session property "user" is required.');
  });

  it('rejects a missing state on Koa, which @State() requires by default', async () => {
    @JsonController()
    class StateController {
      @Get('/things')
      list(@State('user') user: unknown): unknown {
        return user;
      }
    }

    await expect(handle(paramOf(StateController), { context: { state: {} } }, new KoaDriver() as any)).rejects.toThrow(
      'State "user" is required.',
    );
  });

  it('rejects an empty list of files when they are required, as #1557 does for multipart requests', async () => {
    @JsonController()
    class FilesController {
      @Get('/things')
      list(@UploadedFiles('photos', { required: true }) photos: unknown[]): unknown {
        return photos;
      }
    }

    await expect(handle(paramOf(FilesController), { request: { files: [] } })).rejects.toThrow(
      'Uploaded files "photos" are required.',
    );
  });

  it('applies defaults.paramOptions.required to the parameters without a name', async () => {
    @JsonController()
    class DefaultsController {
      @Get('/things')
      list(@QueryParams() query: Record<string, string>): unknown {
        return query;
      }
    }

    const required = paramOf(DefaultsController, { defaults: { paramOptions: { required: true } } });
    const optional = paramOf(DefaultsController);

    expect(required.required).toBe(true);
    expect(optional.required).toBe(false);
    await expect(handle(required, { request: { query: {} } })).rejects.toBeInstanceOf(ParamRequiredError);
    await expect(handle(optional, { request: { query: {} } })).resolves.toEqual({});
  });

  it('rejects a missing current user with an authorization error', async () => {
    @JsonController()
    class ProfileController {
      @Get('/things')
      me(@CurrentUser({ required: true }) user: unknown): unknown {
        return user;
      }
    }
    const driver = new ExpressDriver();
    driver.currentUserChecker = () => undefined;

    await expect(handle(paramOf(ProfileController), { request: {} }, driver)).rejects.toBeInstanceOf(
      AuthorizationRequiredError,
    );
  });
});
