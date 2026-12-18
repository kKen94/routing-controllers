import express from 'express';
import type {
  Application,
  ErrorRequestHandler,
  NextFunction,
  Request,
  RequestHandler,
  Response,
  Router,
} from 'express';
import type { UseMetadata } from '../metadata/use-metadata.js';
import type { MiddlewareMetadata } from '../metadata/middleware-metadata.js';
import type { ActionMetadata } from '../metadata/action-metadata.js';
import type { Action } from '../interfaces/action.interface.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { BaseDriver } from '../driver/base-driver.js';
import type { ExpressMiddlewareInterface } from './interfaces/express-middleware.interface.js';
import type { ExpressErrorMiddlewareInterface } from './interfaces/express-error-middleware.interface.js';
import type {
  ExpressBodyParserOptions,
  ExpressMulter,
  ExpressServerOptions,
} from './interfaces/express-server-options.interface.js';
import { isPromiseLike } from '../utils/is-promise-like.util.js';
import { uploadFields, uploadOptions } from '../utils/upload-options.util.js';
import { hasUnreadBody } from '../utils/unread-body.util.js';
import { JSON_MEDIA_TYPES } from '../utils/body-media-types.util.js';
import { getFromContainer } from '../container/container.js';
import type { ClassConstructor } from '../interfaces/class-constructor.type.js';
import type { ActionType } from '../interfaces/action-type.type.js';
import { HttpError } from '../http-error/http-error.js';
import { InternalServerError } from '../http-error/internal-server-error.js';
import { NotFoundError } from '../http-error/not-found-error.js';
import { PROBLEM_JSON } from '../utils/problem-details.util.js';
import { sendActionResult } from './utils/action-result.util.js';
import { requestValue } from './utils/request-values.util.js';

/**
 * A route method of an Express application, such as `get` or `post`.
 */
type RouteMethod = (path: string | RegExp, ...handlers: (RequestHandler | ErrorRequestHandler)[]) => unknown;

/**
 * multer as the driver calls it: with the merged `options` of the upload decorators of an action.
 */
type MulterCall = (options?: object) => ReturnType<ExpressMulter>;

/**
 * The requests whose action has started, in any Express driver of the process: when several routes match a request,
 * as `@All('/users/me')` and `@Get('/users/:id')` do, or when Express runs a GET route for a HEAD request, only the
 * first route handles it.
 */
const startedRequests = new WeakSet<Request>();

/**
 * Integration with express framework.
 */
export class ExpressDriver extends BaseDriver {
  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  /**
   * The express application, or router, the routes are registered in.
   */
  express: Application | Router;

  /**
   * The express application, or router, as the server factories return it.
   */
  declare app: Application | Router;

  /**
   * Whether the default error handler answers every error that reaches it, and not only those of the requests whose
   * action started. It does in an application or a router that routing-controllers created, where nothing of the
   * application comes before it: such an error is one of its own steps, such as the 400 of Express's router for a
   * parameter that is not valid percent-encoding.
   */
  answersEveryError: boolean;

  /**
   * The CORS middleware of the server options.
   */
  cors?: RequestHandler;

  /**
   * multer, from the server options.
   */
  multer?: ExpressMulter;

  /**
   * The options of the body parsers for every action, from the server options.
   */
  bodyParserOptions: ExpressBodyParserOptions;

  /**
   * The requests whose errors routing-controllers answers, with the action of each, whose format the answer takes.
   * The action is undefined for the errors of global middlewares. Errors of other requests, such as those of the
   * application's own routes, pass the default error handler untouched.
   */
  private readonly errorActions = new WeakMap<object, ActionMetadata | undefined>();

  constructor(app?: Application | Router, options: Pick<ExpressServerOptions, 'cors' | 'multer' | 'bodyParser'> = {}) {
    super();
    // The modules the application passes are checked here, so that a JavaScript caller with the options of earlier
    // versions, such as `cors: true`, gets the fix at startup.
    if (options.cors !== undefined && typeof options.cors !== 'function') {
      throw new TypeError(
        "The cors option takes a middleware, such as cors() from the cors package: import cors from 'cors', then " +
          '{ cors: cors() } or { cors: cors(corsOptions) }.',
      );
    }
    if (options.multer !== undefined && typeof options.multer !== 'function') {
      throw new TypeError("The multer option takes multer itself: import multer from 'multer', then { multer }.");
    }
    this.bodyParserOptions = checkedBodyParserOptions(options.bodyParser);
    this.express = app ?? express();
    this.answersEveryError = app === undefined;
    this.cors = options.cors;
    this.multer = options.multer;
    this.app = this.express;
  }

  /**
   * The application or router the routes are registered in, typed as a router: what the driver registers is the same
   * for both.
   */
  private get router(): Router {
    return this.express;
  }

  // -------------------------------------------------------------------------
  // Public Methods
  // -------------------------------------------------------------------------

  /**
   * Initializes the things driver needs before routes and middlewares registration.
   */
  initialize(): void {
    if (this.cors) this.router.use(this.cors);
  }

  /**
   * Tells why Express cannot give a value to a parameter, if it cannot.
   */
  override findParamProblem(param: ParamMetadata): string | undefined {
    if (param.type === 'state') {
      return (
        '@State() reads the state of a Koa context, which Express does not have: keep the values of a request in ' +
        'response.locals, and read them through @Res().'
      );
    }
    if ((param.type === 'file' || param.type === 'files') && this.multer === undefined) {
      return (
        "uploads need multer, which the server takes as an option: install multer, import multer from 'multer', and " +
        'pass { multer } to createExpressServer or useExpressServer.'
      );
    }
    return undefined;
  }

  /**
   * Registers a global middleware under the route prefix. Its failure, thrown or as a rejected promise, goes on once,
   * through `next`, to the default error handler. So does an HttpError that it passes to `next`, the usual way of an
   * Express middleware; other errors passed to `next` go on to the error middlewares as they are.
   */
  registerMiddleware(middleware: MiddlewareMetadata): void {
    const target = middleware.target as ClassConstructor<
      Partial<ExpressMiddlewareInterface & ExpressErrorMiddlewareInterface>
    >;
    const prototype = target.prototype as Partial<ExpressMiddlewareInterface & ExpressErrorMiddlewareInterface>;
    // A middleware that runs before the actions checks the request: a 4xx status on its errors describes the request.
    const ofRequest = (error: unknown): unknown =>
      middleware.type === 'before' ? this.markRequestError(error) : error;
    let handler: RequestHandler | ErrorRequestHandler;

    if (typeof prototype.error === 'function') {
      const errorTarget = target as ClassConstructor<ExpressErrorMiddlewareInterface>;
      handler = (error: unknown, request: Request, response: Response, next: NextFunction) => {
        callMiddleware(
          () => getFromContainer(errorTarget, { request, response, next }).error(error, request, response, next),
          failure => {
            next(this.expressError(failure));
          },
        );
      };
    } else if (typeof prototype.use === 'function') {
      const useTarget = target as ClassConstructor<ExpressMiddlewareInterface>;
      handler = (request: Request, response: Response, next: NextFunction) => {
        // Without this, Express's own handler would answer an HttpError or a client error passed to next as a 500, or
        // as an HTML page, with its stack.
        const passOn = (error?: unknown): void => {
          ofRequest(error);
          if (error instanceof HttpError || this.clientErrorStatus(error) !== undefined) {
            this.forwardError(error, request, undefined, next);
          } else {
            next(error);
          }
        };
        callMiddleware(
          () => getFromContainer(useTarget, { request, response, next: passOn }).use(request, response, passOn),
          failure => {
            this.forwardError(ofRequest(failure), request, undefined, next);
          },
        );
      };
    } else {
      return;
    }

    // Named after the class, for the stacks and the debugging tools.
    Object.defineProperty(handler, 'name', { value: target.name, writable: true });
    this.router.use(this.routePrefix || '/', handler);
  }

  /**
   * Registers action in the driver, with its middlewares in this order: the route guard, the body parser, the
   * authorization check, the uploads, the `@UseBefore()` middlewares, the action, and the `@UseAfter()` middlewares.
   * A request that fails the authorization check therefore never reaches the middlewares of the action, nor its
   * uploads.
   */
  registerAction(actionMetadata: ActionMetadata, executeCallback: (options: Action) => Promise<unknown>): void {
    const handlers: (RequestHandler | ErrorRequestHandler)[] = [this.routeGuard(actionMetadata)];

    if (actionMetadata.isBodyUsed) handlers.push(this.bodyParser(actionMetadata));
    if (actionMetadata.isAuthorizedUsed) handlers.push(this.authorization(actionMetadata));
    if (actionMetadata.isFileUsed || actionMetadata.isFilesUsed) handlers.push(this.uploads(actionMetadata));

    const uses = [...actionMetadata.controllerMetadata.uses, ...actionMetadata.uses];
    handlers.push(
      ...this.prepareMiddlewares(
        uses.filter(use => !use.afterAction),
        actionMetadata,
      ),
    );
    handlers.push(function routeHandler(request: Request, response: Response, next: NextFunction) {
      // The action answers its own errors; nothing is returned, so that Express never handles a failure a second time.
      void executeCallback({ request, response, next }).catch(next);
    });
    handlers.push(
      ...this.prepareMiddlewares(
        uses.filter(use => use.afterAction),
        actionMetadata,
      ),
    );

    this.routeMethod(actionMetadata.type).call(
      this.router,
      actionMetadata.fullRouteWithPrefix(this.routePrefix),
      ...handlers,
    );
  }

  /**
   * Registers all routes in the framework.
   */
  registerRoutes(): void {
    // Express registers each route as it is declared.
  }

  /**
   * Ends the requests that an action answered, after the global after middlewares: the routes and middlewares that
   * the application registers after routing-controllers are for the other requests. Then registers the default error
   * handler after everything routing-controllers registered, so that the error middlewares of the actions and the
   * global ones run first and can answer. It answers the errors of the requests of routing-controllers that none of
   * them answered, and passes any other error on, unless routing-controllers created the application or router.
   */
  override registerErrorHandler(): void {
    const end: RequestHandler = (request: Request, _response: Response, next: NextFunction) => {
      if (!startedRequests.has(request)) next();
    };
    Object.defineProperty(end, 'name', { value: 'routingControllersEnd', writable: true });
    this.router.use(end);

    if (!this.isDefaultErrorHandlingEnabled) return;
    const handler: ErrorRequestHandler = (error: unknown, request: Request, response: Response, next: NextFunction) => {
      if (!this.errorActions.has(request)) {
        if (!this.answersEveryError) {
          next(error);
          return;
        }
        // Raised before any action started, such as by the router: the error describes the request.
        this.markRequestError(error);
      }
      if (response.headersSent) {
        // An answer is already out. Passing the error on would make Express close the connection, and log it,
        // although the client may have its whole response; a response cut short is closed, so that the client
        // cannot take it for a whole one. The application hears of the error through onLateError.
        this.reportLateError(error, { request, response, next });
        if (!response.writableEnded) response.destroy();
        return;
      }
      this.sendError(error, this.errorActions.get(request), request, response);
    };
    Object.defineProperty(handler, 'name', { value: 'routingControllersErrorHandler', writable: true });
    this.router.use(handler);
  }

  /**
   * Gets param from the request.
   */
  getParamFromRequest(action: Action, param: ParamMetadata): unknown {
    return requestValue(action.request as Request, param);
  }

  /**
   * Whether the request has a body that nothing read.
   */
  override isBodyUnread(action: Action): boolean {
    return hasUnreadBody(action.request as Request);
  }

  /**
   * Handles result of successfully executed controller action. With the `responseValidation` option, a result that
   * goes out as JSON is validated first.
   */
  handleSuccess(result: unknown, action: ActionMetadata, options: Action): void | Promise<void> {
    const response = options.response as Response;
    const next = options.next as NextFunction;

    // The action answered through @Res(): it returned the response, or sent it and returned anything else. There is
    // nothing left to send, and a NotFoundError for an undefined result would write on a response already sent.
    if ((result !== undefined && result === response) || response.headersSent) {
      next();
      return;
    }

    const sent = this.transformResult(result, action, options);
    const checking = this.checkResponse(sent, action);
    if (checking !== undefined) {
      return checking.then(() => {
        this.sendResult(sent, action, options);
      });
    }
    this.sendResult(sent, action, options);
  }

  /**
   * Handles result of failed executed controller action: the error goes through the error middlewares, then to the
   * default error handler, which answers in the format of the action.
   */
  handleError(error: unknown, action: ActionMetadata | undefined, options: Action): void {
    this.forwardError(error, options.request as Request, action, options.next as NextFunction);
  }

  /**
   * A final handler for the requests that nothing answered: a 404, which the driver answers as the errors that no
   * action answers, with the errorFormatter of the driver. A request whose response is under way goes on through
   * `next`. `notFoundHandler()` of the express entry gives one.
   */
  notFoundHandler(): RequestHandler {
    const handler: RequestHandler = (request: Request, response: Response, next: NextFunction) => {
      if (response.headersSent) {
        next();
        return;
      }
      this.sendError(new NotFoundError('Not Found'), undefined, request, response);
    };
    Object.defineProperty(handler, 'name', { value: 'routingControllersNotFound', writable: true });
    return handler;
  }

  // -------------------------------------------------------------------------
  // Protected Methods
  // -------------------------------------------------------------------------

  /**
   * Sends the result of an action, as `transformResult` gave it.
   */
  protected sendResult(result: unknown, action: ActionMetadata, options: Action): void {
    sendActionResult(result, action, options, error => {
      this.handleError(error, action, options);
    });
  }

  /**
   * Creates middlewares from the given "use"-s. The failure of a middleware class, thrown or as a rejected promise,
   * goes on once, through `next`, in the format of the action. An error that a middleware before the action passes to
   * `next` describes the request, as one it throws, whether the middleware is a class or a function.
   */
  protected prepareMiddlewares(
    uses: UseMetadata[],
    actionMetadata: ActionMetadata,
  ): (RequestHandler | ErrorRequestHandler)[] {
    return uses.map(use => {
      const prototype = use.middleware.prototype as
        Partial<ExpressMiddlewareInterface & ExpressErrorMiddlewareInterface> | undefined;
      if (typeof prototype?.use === 'function') return this.classMiddleware(use, actionMetadata);
      if (typeof prototype?.error === 'function') {
        const target = use.middleware as ClassConstructor<ExpressErrorMiddlewareInterface>;
        return (error: unknown, request: Request, response: Response, next: NextFunction) => {
          callMiddleware(
            () => getFromContainer(target, { request, response, next }).error(error, request, response, next),
            failure => {
              next(this.expressError(failure));
            },
          );
        };
      }
      const middleware = use.middleware as RequestHandler | ErrorRequestHandler;
      // Express tells an error middleware by its four parameters, so those are kept as they are, as are the
      // middlewares after the action.
      if (use.afterAction || middleware.length >= 4) return middleware;
      const handler = middleware as RequestHandler;
      const checked = (request: Request, response: Response, next: NextFunction): void => {
        const passOn = ((error?: unknown) => {
          this.markRequestError(error);
          next(error as Parameters<NextFunction>[0]);
        }) as NextFunction;
        callMiddleware(
          () => handler(request, response, passOn),
          failure => {
            this.forwardError(this.markRequestError(failure), request, actionMetadata, next);
          },
        );
      };
      // Named after the function, for the stacks and the debugging tools.
      Object.defineProperty(checked, 'name', { value: handler.name, writable: true });
      return checked;
    });
  }

  // -------------------------------------------------------------------------
  // Private Methods
  // -------------------------------------------------------------------------

  /**
   * The handler of a middleware class with `use()`. A middleware that runs before the action checks the request: a
   * 4xx status on the errors that it throws, or passes to `next`, describes the request.
   */
  private classMiddleware(use: UseMetadata, actionMetadata: ActionMetadata): RequestHandler {
    const target = use.middleware as ClassConstructor<ExpressMiddlewareInterface>;
    const ofRequest = (error: unknown): unknown => (use.afterAction ? error : this.markRequestError(error));
    return (request: Request, response: Response, next: NextFunction) => {
      const passOn = ((error?: unknown) => {
        ofRequest(error);
        next(error as Parameters<NextFunction>[0]);
      }) as NextFunction;
      callMiddleware(
        () => getFromContainer(target, { request, response, next: passOn }).use(request, response, passOn),
        failure => {
          this.forwardError(ofRequest(failure), request, actionMetadata, next);
        },
      );
    };
  }

  /**
   * Starts the action of a request once, and marks the request as one whose errors routing-controllers answers. A
   * request that an earlier matching route started skips the steps of this route, and goes on to what comes after
   * the routes, such as the global after middlewares.
   */
  private routeGuard(actionMetadata: ActionMetadata): RequestHandler {
    return (request: Request, _response: Response, next: NextFunction) => {
      if (startedRequests.has(request)) {
        next('route');
        return;
      }
      startedRequests.add(request);
      this.errorActions.set(request, actionMetadata);
      next();
    };
  }

  /**
   * Parses the body of the action's requests: as JSON for JSON actions, those of the JSON media types that Koa takes
   * too, as text otherwise, with the options of the server, then those of the body decorators of the action. A body
   * that cannot be parsed, or is too large, is answered as a 400 or a 413 in the format of the action.
   */
  private bodyParser(actionMetadata: ActionMetadata): RequestHandler {
    const { json, text } = this.bodyParserOptions;
    // Typed as an Express handler: connect's type of the parsers wants its own subclass of IncomingMessage.
    const parse: RequestHandler = actionMetadata.isJsonTyped
      ? express.json({ type: [...JSON_MEDIA_TYPES], ...json, ...actionMetadata.bodyExtraOptions })
      : express.text({ ...text, ...actionMetadata.bodyExtraOptions });
    return (request: Request, response: Response, next: NextFunction) => {
      parse(request, response, (error?: unknown) => {
        if (error === undefined || error === null) {
          next();
          return;
        }
        this.forwardError(this.requestBodyError(error), request, actionMetadata, next);
      });
    };
  }

  /**
   * Checks the authorization of the action's requests, before any middleware of the action runs.
   */
  private authorization(actionMetadata: ActionMetadata): RequestHandler {
    return (request: Request, response: Response, next: NextFunction) => {
      void this.authorize(actionMetadata, { request, response, next }).then(
        () => {
          next();
        },
        (error: unknown) => {
          this.forwardError(this.markRequestError(error), request, actionMetadata, next);
        },
      );
    };
  }

  /**
   * Receives the files of the action's requests with one multer middleware for all its upload parameters, so that
   * each of them gets its field. The `options` of the upload decorators are merged, in the order of the parameters.
   * An upload over a limit is answered as a 413, any other fault of the upload as a 400.
   */
  private uploads(actionMetadata: ActionMetadata): RequestHandler {
    const multer = this.multer as MulterCall;
    const params = actionMetadata.params.filter(param => param.type === 'file' || param.type === 'files');
    const upload = multer(uploadOptions(params)).fields(uploadFields(params));
    return (request: Request, response: Response, next: NextFunction) => {
      void upload(request, response, (error?: unknown) => {
        if (error === undefined || error === null) {
          next();
          return;
        }
        this.forwardError(this.uploadError(error), request, actionMetadata, next);
      });
    };
  }

  /**
   * Passes an error on to the error middlewares, once, marking the request as one whose errors routing-controllers
   * answers in the format of the given action.
   */
  private forwardError(error: unknown, request: Request, action: ActionMetadata | undefined, next: NextFunction): void {
    if (action !== undefined || !this.errorActions.has(request)) this.errorActions.set(request, action);
    next(this.expressError(error));
  }

  /**
   * The value to give `next` for an error. Express reads a falsy value as no error, and 'route' or 'router' as an
   * instruction to skip routes, so these become an InternalServerError.
   */
  private expressError(error: unknown): unknown {
    const value = this.errorOf(error);
    return value === 'route' || value === 'router' ? new InternalServerError('Internal Server Error') : value;
  }

  /**
   * Answers an error in the format of the request, with the response of the default error handler, or the one of the
   * errorFormatter: JSON for JSON actions, text for the others, and for the errors that no action answers, JSON on a
   * server whose actions are all JSON-typed, else as the Accept header of the request prefers.
   */
  private sendError(error: unknown, action: ActionMetadata | undefined, request: Request, response: Response): void {
    // The headers of the action describe its successful response, not an error: a Content-Type, a Location or a
    // Cache-Control of the action would mislabel the error or let caches keep it.
    if (action !== undefined) for (const name of Object.keys(action.headers)) response.removeHeader(name);
    const options: Action = { request, response };
    const errorResponse = this.errorResponse(error, action, options);
    const { contentType, json } = this.errorBodyFormat(errorResponse, action, options);
    const headers = this.errorResponseHeaders(errorResponse);
    for (const [name, value] of headers) response.set(name, value);
    response.set('Cache-Control', 'no-store');
    // The type is set even for JSON, which Express would otherwise leave to a Content-Type that a middleware set; with
    // nosniff, browsers never take an error that quotes the request for HTML.
    response.set('X-Content-Type-Options', 'nosniff');
    if (this.isNegotiatedError(action)) response.vary('Accept');
    response.status(errorResponse.status).set('Content-Type', contentType);
    if (!json) {
      response.send(errorResponse.body);
      return;
    }
    try {
      // res.json applies the JSON settings of the application, such as 'json escape', and writes nothing when the
      // body cannot be serialized.
      response.json(errorResponse.body);
    } catch {
      for (const [name] of headers) response.removeHeader(name);
      const serverError = this.serverErrorResponse();
      response.status(serverError.status).set('Content-Type', PROBLEM_JSON).json(serverError.body);
    }
  }

  /**
   * The route method of the Express application or router for an action type.
   */
  private routeMethod(type: ActionType): RouteMethod {
    const method: unknown = Reflect.get(this.router, type.toLowerCase());
    if (!isRouteMethod(method)) throw new TypeError(`Express has no route method for ${type} actions.`);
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
 * Calls a middleware so that its failure, thrown or as a rejected promise, is reported once. Nothing is returned to
 * Express, which would otherwise pass a rejected promise to `next` a second time.
 */
function callMiddleware(call: () => unknown, onFailure: (error: unknown) => void): void {
  let result: unknown;
  try {
    result = call();
  } catch (error) {
    onFailure(error);
    return;
  }
  if (isPromiseLike(result)) {
    void result.then(undefined, onFailure);
  }
}

/**
 * The bodyParser option of the server, checked: the options of express.json() and of express.text(), each an object,
 * so that a JavaScript caller who gives the options of one parser directly, such as `{ limit: '1mb' }`, learns it at
 * startup rather than having them ignored.
 */
function checkedBodyParserOptions(options: unknown): ExpressBodyParserOptions {
  if (options === undefined) return {};
  const isOptions = (value: unknown): boolean => typeof value === 'object' && value !== null && !Array.isArray(value);
  const parts = isOptions(options) ? Object.entries(options as object) : undefined;
  if (
    parts?.every(
      ([name, value]) => (name === 'json' || name === 'text') && (value === undefined || isOptions(value)),
    ) !== true
  ) {
    throw new TypeError(
      'The bodyParser option takes the options of express.json() and of express.text(), such as ' +
        "{ json: { limit: '1mb' }, text: { limit: '1mb' } }.",
    );
  }
  return options as ExpressBodyParserOptions;
}
