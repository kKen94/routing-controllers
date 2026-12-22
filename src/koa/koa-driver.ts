import { bodyParser } from '@koa/bodyparser';
import Router from '@koa/router';
import type { RouterContext, RouterInstance, RouterMiddleware } from '@koa/router';
import Koa from 'koa';
import type { Context, Middleware, Next } from 'koa';
import { METHODS } from 'node:http';
import type { IncomingMessage } from 'node:http';
import type { Action } from '../interfaces/action.interface.js';
import type { ActionMetadata } from '../metadata/action-metadata.js';
import { BaseDriver } from '../driver/base-driver.js';
import type { MiddlewareMetadata } from '../metadata/middleware-metadata.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import type { UseMetadata } from '../metadata/use-metadata.js';
import type { KoaMiddlewareInterface } from './interfaces/koa-middleware.interface.js';
import type { KoaBodyParserOptions, KoaMulter, KoaServerOptions } from './interfaces/koa-server-options.interface.js';
import { getFromContainer } from '../container/container.js';
import type { ClassConstructor } from '../interfaces/class-constructor.type.js';
import type { ActionType } from '../interfaces/action-type.type.js';
import { redirectTarget } from '../utils/redirect.util.js';
import { resultStatus } from '../utils/result-status.util.js';
import { checkKoaDriverOptions } from './utils/driver-options.util.js';
import { setActionHeaders, setResultBody } from './utils/result.util.js';
import { jsonText, unmatchedRequestError, utf8ContentType } from './utils/error-response.util.js';
import type { ErrorResponse } from '../interfaces/error-response.interface.js';
import { uploadFields, uploadOptions } from '../utils/upload-options.util.js';
import { parseCookieHeader } from '../utils/cookie.util.js';
import { ownValue } from '../utils/own-value.util.js';
import { hasUnreadBody } from '../utils/unread-body.util.js';
import {
  areDecodable,
  prefixMatcher,
  regExpParamNames,
  regExpParams,
  undecodableParamError,
} from '../utils/route.util.js';

/**
 * A route method of a @koa/router router, such as `get` or `post`.
 */
type RouteMethod = (path: string | RegExp, ...middleware: RouterMiddleware[]) => unknown;

/**
 * @koa/multer as the driver calls it: with the merged `options` of the upload decorators of an action.
 */
type MulterCall = (options?: object) => ReturnType<KoaMulter>;

/**
 * The methods whose requests the body parser reads: all those of Node.js, such as REPORT, SEARCH or PROPFIND, which
 * `@Method()` and `@All()` take. @koa/bodyparser reads only POST, PUT and PATCH by default; like Express, and like
 * koa-bodyparser before it, the driver reads the body of any request to an action that uses it.
 */
const PARSED_METHODS: string[] = [...METHODS];

/**
 * The body types of a JSON action: a form, which any page can post to the server with the cookies of its user, is
 * parsed only when the options of `@Body()` enable it, with `enableTypes: ['json', 'form']`.
 */
const JSON_ONLY: Parameters<typeof bodyParser>[0] = { enableTypes: ['json'] };

/**
 * The requests whose action has started, in any Koa driver of the process: when several routes match a request, as
 * `@All('/users/me')` and `@Get('/users/:id')` do, only the first route handles it.
 */
const startedRequests = new WeakSet<IncomingMessage>();

/**
 * Integration with koa framework.
 */
export class KoaDriver extends BaseDriver {
  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  /**
   * The koa application the routes are registered in.
   */
  koa: Koa;

  /**
   * The koa application, as the server factories return it.
   */
  declare app: Koa;

  /**
   * The router of the controller actions.
   */
  router: RouterInstance;

  /**
   * The CORS middleware of the server options.
   */
  cors?: Middleware;

  /**
   * @koa/multer, from the server options.
   */
  multer?: KoaMulter;

  /**
   * The options of @koa/bodyparser for every action, from the server options.
   */
  bodyParserOptions: KoaBodyParserOptions;

  constructor(
    koa?: Koa,
    router?: RouterInstance,
    options: Pick<KoaServerOptions, 'cors' | 'multer' | 'bodyParser'> = {},
  ) {
    super();
    checkKoaDriverOptions(options);
    this.bodyParserOptions = options.bodyParser ?? {};
    this.koa = koa ?? new Koa();
    this.router = router ?? new Router();
    this.cors = options.cors;
    this.multer = options.multer;
    this.app = this.koa;
  }

  // -------------------------------------------------------------------------
  // Public Methods
  // -------------------------------------------------------------------------

  /**
   * Initializes the things driver needs before routes and middleware registration.
   */
  initialize(): void {
    const { prefix } = this.router.opts;
    if (prefix !== undefined && prefix !== '') {
      throw new TypeError(
        `The router of KoaDriver has a prefix of its own, '${prefix}', where the global middlewares would not run: ` +
          'create it without the prefix, and use the routePrefix option.',
      );
    }
    if (this.cors) this.koa.use(this.cors);
  }

  /**
   * Tells why Koa cannot give a value to a parameter, if it cannot.
   */
  override findParamProblem(param: ParamMetadata): string | undefined {
    if ((param.type === 'file' || param.type === 'files') && this.multer === undefined) {
      return (
        'uploads need @koa/multer, which the server takes as an option: install multer and @koa/multer, ' +
        "import multer from '@koa/multer', and pass { multer } to createKoaServer, to useKoaServer or to the " +
        'constructor of KoaDriver.'
      );
    }
    return undefined;
  }

  /**
   * Registers a global middleware. It runs for the requests under the route prefix, in every letter case that the
   * router matches, as on Express. Its own failure, thrown or as a rejected promise, is answered once by the default
   * error handler, as on Express; the failures of the middlewares and routes after it are theirs, and go on unchanged.
   */
  registerMiddleware(middleware: MiddlewareMetadata): void {
    const target = middleware.target as ClassConstructor<KoaMiddlewareInterface>;
    if (typeof (target.prototype as Partial<KoaMiddlewareInterface>).use !== 'function') return;
    const isUnderPrefix = this.prefixTest();
    const handler: Middleware = async (context: Context, next: Next) => {
      if (!isUnderPrefix(context)) return next() as Promise<unknown>;
      let downstream: { error: unknown } | undefined;
      const guardedNext: Next = () =>
        next().catch((error: unknown) => {
          downstream = { error };
          throw error;
        });
      const action: Action = { request: context.request, response: context.response, context, next: guardedNext };
      try {
        return await getFromContainer(target, action).use(context, guardedNext);
      } catch (error) {
        // A failure that comes back through next belongs to a later step, which answered it or passed it on.
        if (downstream !== undefined && downstream.error === error) throw error;
        // A middleware that runs before the actions checks the request: a 4xx status on its errors describes it.
        await this.handleError(middleware.type === 'before' ? this.markRequestError(error) : error, undefined, action);
        return undefined;
      }
    };
    // Named after the class, for the stacks and the debugging tools.
    Object.defineProperty(handler, 'name', { value: target.name, writable: true });
    this.koa.use(handler);
  }

  /**
   * Registers action in the driver, with its middlewares in this order: the route guard, the body parser, the
   * authorization check, the uploads, the `@UseBefore()` middlewares, the action, and the `@UseAfter()` middlewares.
   * A request that fails the authorization check therefore never reaches the middlewares of the action, nor its
   * uploads.
   */
  registerAction(actionMetadata: ActionMetadata, executeCallback: (options: Action) => Promise<unknown>): void {
    let route = actionMetadata.fullRouteWithPrefix(this.routePrefix);

    // A default router answers '/list' with a trailing slash too, on both drivers. That of Express drops the trailing
    // slashes of a route other than '/', so that '/list/' answers '/list' as well, and that of @koa/router keeps them:
    // they are dropped here. A strict router answers each route only as it is written, on both drivers.
    if (typeof route === 'string' && route !== '/' && this.router.opts.strict !== true) {
      route = route.replace(/\/+$/, '');
    }

    const middlewares: RouterMiddleware[] = [this.routeParams(route)];
    if (actionMetadata.isBodyUsed) middlewares.push(this.bodyParser(actionMetadata));
    if (actionMetadata.isAuthorizedUsed) middlewares.push(this.authorization(actionMetadata));
    if (actionMetadata.isFileUsed || actionMetadata.isFilesUsed) middlewares.push(this.uploads(actionMetadata));

    const uses = [...actionMetadata.controllerMetadata.uses, ...actionMetadata.uses];
    middlewares.push(
      ...this.prepareMiddlewares(
        uses.filter(use => !use.afterAction),
        actionMetadata,
      ),
    );
    middlewares.push((context: RouterContext, next: Next) => executeCallback(actionOf(context, next)));
    middlewares.push(
      ...this.prepareMiddlewares(
        uses.filter(use => use.afterAction),
        actionMetadata,
      ),
    );

    this.routeMethod(actionMetadata.type).call(this.router, route, guardedRoute(middlewares, this.prefixTest()));
  }

  /**
   * Registers all routes in the framework.
   */
  registerRoutes(): void {
    this.koa.use(this.router.routes());
    this.koa.use(this.router.allowedMethods());
  }

  /**
   * Ends the requests that an action answered, after the global after middlewares: the routes and middlewares that
   * the application registers after routing-controllers are for the other requests, as on Express.
   */
  override registerErrorHandler(): void {
    const end: Middleware = (context: Context, next: Next) =>
      startedRequests.has(context.req) ? Promise.resolve() : next();
    Object.defineProperty(end, 'name', { value: 'routingControllersEnd', writable: true });
    this.koa.use(end);
  }

  /**
   * Whether the request has a body that nothing read.
   */
  override isBodyUnread(action: Action): boolean {
    return hasUnreadBody((action.context as Context).req);
  }

  /**
   * Gets param from the request. A named value is an own key of its object: a name such as `constructor` reads nothing
   * from the prototype of a JSON body, of the state or of a session.
   */
  getParamFromRequest(actionOptions: Action, param: ParamMetadata): unknown {
    const context = actionOptions.context as RouterContext;
    const request = context.request;
    switch (param.type) {
      case 'body':
        // A request without a body gives {}, as on Express, so that a validated body is never skipped.
        return request.body ?? {};

      case 'body-param':
        return ownValue(request.body, param.name);

      case 'param':
        return ownValue(context.params, param.name);

      case 'params':
        return context.params;

      case 'session':
        return (context as { session?: unknown }).session;

      case 'session-param':
        return ownValue(sessionOf(context), param.name);

      case 'state':
        // The name of @State() is optional: without it, the whole state.
        if (param.name === undefined) return context.state;
        return ownValue(context.state, param.name);

      case 'query':
        return ownValue(context.query, param.name);

      case 'queries':
        return context.query;

      case 'file':
        return (ownValue(uploadedFiles(request), param.name) as unknown[] | undefined)?.[0];

      case 'files':
        return ownValue(uploadedFiles(request), param.name) ?? [];

      case 'header':
        return ownValue(context.headers, param.name?.toLowerCase());

      case 'headers':
        return request.headers;

      case 'cookie':
        if (context.headers.cookie === undefined) return undefined;
        return ownValue(parseCookieHeader(context.headers.cookie), param.name);

      case 'cookies':
        if (request.headers.cookie === undefined) return {};
        return parseCookieHeader(request.headers.cookie);

      default:
        // The request, the response, the context and the values of custom decorators are read elsewhere.
        return undefined;
    }
  }

  /**
   * Handles result of successfully executed controller action. With the `responseValidation` option, a result that
   * goes out as JSON is validated first.
   */
  handleSuccess(result: unknown, action: ActionMetadata, options: Action): Promise<unknown> {
    const context = options.context as Context;
    const next = options.next as Next;

    // The action answered by itself: it returned the context or the response, set the body and returned nothing, or
    // wrote on the Node.js response. Nothing is left to set, and a NotFoundError for an undefined result would replace
    // its answer.
    if (
      (result !== undefined && result !== null && (result === options.response || result === context)) ||
      (result === undefined && context.body !== undefined && context.body !== null) ||
      context.headerSent ||
      context.respond === false
    ) {
      return next();
    }

    const sent = this.transformResult(result, action, options);
    const checking = this.checkResponse(sent, action);
    if (checking !== undefined) return checking.then(() => this.setResult(sent, action, options));
    return this.setResult(sent, action, options);
  }

  /**
   * Sets the result of an action on the context, as `transformResult` gave it, with the status of `resultStatus` and
   * the headers of the action, then lets the next steps run.
   */
  protected setResult(result: unknown, action: ActionMetadata, options: Action): Promise<unknown> {
    const context = options.context as Context;
    const next = options.next as Next;
    const status = resultStatus(result, action, options);
    let finish: () => Promise<unknown> = next;

    if (action.redirect) {
      context.redirect(redirectTarget(action.redirect, result));
    } else if (action.renderedTemplate) {
      // A renderer such as @koa/ejs or koa-views gives the context its render().
      const template = action.renderedTemplate;
      const renderOptions: object = result instanceof Object ? result : {};
      const view = context as Context & {
        locals?: object;
        render(template: string, locals: object): Promise<unknown>;
      };
      finish = () => view.render(template, { ...view.locals, ...renderOptions }).then(next);
    } else {
      setResultBody(context, result, action);
    }

    // After the body, whose setter changes the status, and after redirect(), which sets a 302.
    if (status !== undefined) context.status = status;
    setActionHeaders(context, action);
    return finish();
  }

  /**
   * Handles result of failed executed controller action. With the default error handler off, the error goes on to
   * the middlewares of the application, as Koa errors do.
   */
  handleError(failure: unknown, action: ActionMetadata | undefined, options: Action): Promise<void> {
    const error = this.errorOf(failure);
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the failure goes on to Koa as the application threw it.
    if (!this.isDefaultErrorHandlingEnabled) return Promise.reject(error);
    const context = options.context as Context;
    // The response is already out: nothing can be added to it. The application hears of the error through
    // onLateError.
    if (context.headerSent || context.respond === false) {
      this.reportLateError(error, options);
      return Promise.resolve();
    }

    // The headers of the action describe its successful response, not an error: a Content-Type, a Location or a
    // Cache-Control of the action would mislabel the error or let caches keep it.
    if (action !== undefined) for (const name of Object.keys(action.headers)) context.remove(name);
    this.writeError(this.errorResponse(error, action, options), action, context, options);
    return Promise.resolve();
  }

  /**
   * Answers on Koa the errors that no action answers: an unmatched request, which Koa would answer with a 404 in
   * text, and a method that its route does not take, a 405 or a 501 with the methods of the route in Allow from
   * `allowedMethods()`, as the other errors of the server, with their problem details on a JSON server. Run first, it
   * sees the response that all the other middlewares leave: one with that status and no body. `createKoaServer` uses
   * it, and `useKoaServer` does not, since an application of your own may answer these requests itself. To use it
   * there, create the driver, with the `cors`, `multer` and `bodyParser` options of the server:
   * `const driver = new KoaDriver(app, undefined, { bodyParser }); driver.answerUnmatchedRequests();
   * createExecutor(driver, options);`.
   */
  answerUnmatchedRequests(): void {
    this.koa.use(async (context: Context, next: Next) => {
      await next();
      // A body that is null was set, as the empty body of a 404 of @OnUndefined(). A step that answers on the Node.js
      // response itself, with `context.respond = false`, may write it later, while Koa's status is still its 404.
      const answered = context.body !== undefined || context.respond === false || context.headerSent;
      if (!this.isDefaultErrorHandlingEnabled || answered) return;
      const error = unmatchedRequestError(context.status, context.response.get('Allow'));
      if (error !== undefined) await this.handleError(error, undefined, actionOf(context, next));
    });
  }

  /**
   * Writes an error response on the context. The type is set before the body: Koa infers HTML from a string body
   * that starts with '<'. A JSON body is serialized here rather than by Koa, after the error handling: a body that JSON
   * cannot write, such as one with a cycle, is answered with a generic 500 instead.
   */
  private writeError(
    response: ErrorResponse,
    action: ActionMetadata | undefined,
    context: Context,
    options: Action,
  ): void {
    const { contentType, json } = this.errorBodyFormat(response, action, options);
    const body = json ? jsonText(response.body) : response.body;
    if (body === undefined) {
      this.writeError(this.serverErrorResponse(), action, context, options);
      return;
    }
    for (const [name, value] of this.errorResponseHeaders(response)) context.set(name, value);
    context.status = response.status;
    // With nosniff, browsers never take an error that quotes the request for HTML.
    context.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    if (this.isNegotiatedError(action)) context.vary('Accept');
    // In UTF-8, as Express writes it, and as Koa writes a string body.
    context.set('Content-Type', utf8ContentType(contentType));
    context.body = body;
  }

  // -------------------------------------------------------------------------
  // Protected Methods
  // -------------------------------------------------------------------------

  /**
   * Creates middlewares from the given "use"-s. The failure of a middleware, a class or a plain function, is answered
   * once in the format of the action, as on Express; the failures of the steps after it are theirs, and go on
   * unchanged.
   */
  protected prepareMiddlewares(uses: UseMetadata[], actionMetadata: ActionMetadata): RouterMiddleware[] {
    return uses.map(use => {
      const prototype = use.middleware.prototype as Partial<KoaMiddlewareInterface> | undefined;
      const target = use.middleware as ClassConstructor<KoaMiddlewareInterface>;
      const run: RouterMiddleware =
        typeof prototype?.use === 'function'
          ? (context, next) => getFromContainer(target, actionOf(context, next)).use(context, next)
          : (use.middleware as RouterMiddleware);
      const middleware = async (context: RouterContext, next: Next): Promise<unknown> => {
        let downstream: { error: unknown } | undefined;
        const guardedNext: Next = () =>
          next().catch((error: unknown) => {
            downstream = { error };
            throw error;
          });
        try {
          return await run(context, guardedNext);
        } catch (error) {
          // A failure that comes back through next belongs to a later step, which answered it or passed it on.
          if (downstream !== undefined && downstream.error === error) throw error;
          // A middleware that runs before the action checks the request: a 4xx status on its errors describes it.
          const failure = use.afterAction ? error : this.markRequestError(error);
          await this.handleError(failure, actionMetadata, actionOf(context, guardedNext));
          return undefined;
        }
      };
      // Named after the class or function, for the stacks and the debugging tools.
      Object.defineProperty(middleware, 'name', { value: use.middleware.name, writable: true });
      return middleware;
    });
  }

  // -------------------------------------------------------------------------
  // Private Methods
  // -------------------------------------------------------------------------

  /**
   * The test that tells whether the path that the router matches is under the prefix, for the global middlewares and
   * the routes alike. The path is that of the request, unless the application gives another one to the router, with its
   * `routerPath` option, or to the context, as its `newRouterPath`.
   */
  private prefixTest(): (context: Context) => boolean {
    const { sensitive, routerPath } = this.router.opts;
    const isUnderPrefix = prefixMatcher(this.routePrefix, sensitive === true);
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty path counts as none, as in @koa/router.
    return context => isUnderPrefix(routerPath || (context as Partial<RouterContext>).newRouterPath || context.path);
  }

  /**
   * Checks the parameters of the action's route, as the router of Express does: a parameter that is not valid
   * percent-encoding, which @koa/router would keep as written, answers the request with a 400 before any step of the
   * action runs, in the format of an error that no action answers. A regular expression route gets its parameters,
   * which @koa/router leaves empty for such routes: the captures, named as Express names them.
   */
  private routeParams(route: string | RegExp): RouterMiddleware {
    const names = route instanceof RegExp ? regExpParamNames(route) : undefined;
    return async (context: RouterContext, next: Next) => {
      // @koa/router sets the captures before the steps of every route that it matches, though its types make them
      // optional.
      const captures = context.captures ?? /* istanbul ignore next */ [];
      if (!areDecodable(captures)) {
        await this.handleError(this.markRequestError(undecodableParamError()), undefined, actionOf(context, next));
        return;
      }
      if (names !== undefined) context.params = regExpParams(names, captures);
      await next();
    };
  }

  /**
   * Parses the body of the action's requests, with the options of the server, then those of the body decorators of
   * the action: JSON only for a JSON action, as on Express, unless its own options enable other types, and JSON and
   * forms for the others, as @koa/bodyparser does by default. A body that cannot be parsed, or is too large, is
   * answered as a 400 or a 413 in the format of the action.
   */
  private bodyParser(actionMetadata: ActionMetadata): RouterMiddleware {
    const parse = bodyParser({
      parsedMethods: PARSED_METHODS,
      ...this.bodyParserOptions,
      ...(actionMetadata.isJsonTyped ? JSON_ONLY : undefined),
      ...actionMetadata.bodyExtraOptions,
    });
    return async (context: RouterContext, next: Next) => {
      try {
        // Only the parsing is guarded here: the failures of the next steps are theirs.
        await parse(context, () => Promise.resolve());
      } catch (error) {
        await this.handleError(this.requestBodyError(error), actionMetadata, actionOf(context, next));
        return;
      }
      await next();
    };
  }

  /**
   * Checks the authorization of the action's requests, before any middleware of the action runs.
   */
  private authorization(actionMetadata: ActionMetadata): RouterMiddleware {
    return async (context: RouterContext, next: Next) => {
      const action = actionOf(context, next);
      try {
        await this.authorize(actionMetadata, action);
      } catch (error) {
        await this.handleError(this.markRequestError(error), actionMetadata, action);
        return;
      }
      await next();
    };
  }

  /**
   * Receives the files of the action's requests with one @koa/multer middleware for all its upload parameters, so
   * that each of them gets its field. The `options` of the upload decorators are merged, in the order of the
   * parameters. An upload over a limit is answered as a 413, any other fault of the upload as a 400.
   */
  private uploads(actionMetadata: ActionMetadata): RouterMiddleware {
    const multer = this.multer as MulterCall;
    const params = actionMetadata.params.filter(param => param.type === 'file' || param.type === 'files');
    const upload = multer(uploadOptions(params)).fields(uploadFields(params));
    return async (context: RouterContext, next: Next) => {
      try {
        // Only the upload is guarded here: the failures of the next steps are theirs.
        await upload(context, () => Promise.resolve());
      } catch (error) {
        await this.handleError(this.uploadError(error), actionMetadata, actionOf(context, next));
        return;
      }
      await next();
    };
  }

  /**
   * The route method of the router for an action type.
   */
  private routeMethod(type: ActionType): RouteMethod {
    const method: unknown = Reflect.get(this.router, type.toLowerCase());
    if (!isRouteMethod(method)) throw new TypeError(`@koa/router has no route method for ${type} actions.`);
    return method;
  }
}

/**
 * Whether a property of the router, read by the name of an action type, is a function, which the driver calls as the
 * route method of that type.
 */
function isRouteMethod(value: unknown): value is RouteMethod {
  return typeof value === 'function';
}

/**
 * Runs the steps of an action as one middleware, so that an action starts once per request. A request that an earlier
 * matching route started skips all the steps of this route, and goes on to what comes after the routes, such as the
 * global after middlewares, as on Express. @koa/router chains the steps of every route that matches a request, so a
 * guard among the steps could only stop the whole chain. So does a request outside the prefix, for which the global
 * middlewares did not run: an expression with the flag i matches the prefix in any letter case, on a case-sensitive
 * router too.
 */
function guardedRoute(
  steps: readonly RouterMiddleware[],
  isUnderPrefix: (context: Context) => boolean,
): RouterMiddleware {
  return (context: RouterContext, next: Next) => {
    if (startedRequests.has(context.req) || !isUnderPrefix(context)) return next() as Promise<unknown>;
    startedRequests.add(context.req);
    // As in koa-compose, which @koa/router runs the steps with: each step calls next once, and a step that throws
    // gives a rejected promise.
    let reached = -1;
    const dispatch = (index: number): Promise<unknown> => {
      if (index <= reached) return Promise.reject(new Error('next() called multiple times'));
      reached = index;
      const step = steps[index];
      if (step === undefined) return next() as Promise<unknown>;
      try {
        return Promise.resolve(step(context, () => dispatch(index + 1)));
      } catch (error) {
        // The steps of the driver are async functions, which reject rather than throw: this keeps a step that would
        // throw from bypassing the guards of the middlewares before it.
        /* istanbul ignore next */
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a step may throw any value, which goes on as thrown, as in koa-compose.
        return Promise.reject(error);
      }
    };
    return dispatch(0);
  };
}

function actionOf(context: Context, next: Next): Action {
  return { request: context.request, response: context.response, context, next };
}

/**
 * The session of a request, which a session middleware such as koa-session sets.
 */
function sessionOf(context: object): Record<string, unknown> {
  const session = (context as { session?: Record<string, unknown> | null }).session;
  if (session === undefined || session === null) {
    throw new TypeError(
      '@SessionParam() reads the session of the request, which no session middleware set: register one, such as ' +
        'koa-session, before the routes.',
    );
  }
  return session;
}

/**
 * The files @koa/multer received, by field.
 */
function uploadedFiles(request: object): Record<string, unknown[] | undefined> | undefined {
  return (request as { files?: Record<string, unknown[] | undefined> }).files;
}
