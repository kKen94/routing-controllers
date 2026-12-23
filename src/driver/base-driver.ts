import type { ServerResponse } from 'node:http';
import type { Readable } from 'node:stream';
import type { ValidatorOptions } from '@kken94/class-validator';
import { type ClassTransformOptions, instanceToPlain } from '@kken94/class-transformer';

import { AccessDeniedError } from '../error/access-denied-error.js';
import { AuthorizationCheckerNotDefinedError } from '../error/authorization-checker-not-defined-error.js';
import { AuthorizationRequiredError } from '../error/authorization-required-error.js';
import { BadRequestError } from '../http-error/bad-request-error.js';
import { HttpError } from '../http-error/http-error.js';
import { InternalServerError } from '../http-error/internal-server-error.js';
import { PayloadTooLargeError } from '../http-error/payload-too-large-error.js';
import type { CurrentUserChecker } from '../interfaces/current-user-checker.type.js';
import type { AuthorizationChecker } from '../interfaces/authorization-checker.type.js';
import type { ErrorFormatter } from '../interfaces/error-formatter.type.js';
import type { ErrorResponse } from '../interfaces/error-response.interface.js';
import type { LateErrorHandler } from '../interfaces/late-error-handler.type.js';
import type { ActionMetadata } from '../metadata/action-metadata.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import type { MiddlewareMetadata } from '../metadata/middleware-metadata.js';
import type { Action } from '../interfaces/action.interface.js';
import type { RoutingControllersOptions } from '../interfaces/routing-controllers-options.interface.js';
import {
  clientErrorHeaders,
  headerValue,
  httpErrorHeaders,
  isHeaderValue,
  responseHeaders,
} from '../utils/error-headers.util.js';
import { nameOfAction } from '../utils/class-name.util.js';
import { isPromiseLike } from '../utils/is-promise-like.util.js';
import { isStream } from '../utils/is-stream.util.js';
import { bareMediaType, EVENT_STREAM, isJsonMediaType } from '../utils/media-type.util.js';
import { isJsonObject, PROBLEM_JSON, problemDetails, statusTitle } from '../utils/problem-details.util.js';
import { isErrorStatus, isStatusCode } from '../utils/status-code.util.js';
import { responseTransformOf } from './response-transform.js';
import { type ResponseCheck, responseClassesOf, validateResponse } from './response-validator.js';
import { checkWrittenEvents } from './server-sent-event.js';
import { endResult, givesValues, openValues } from './value-stream.js';

/**
 * The messages of busboy, the multipart parser of multer, for a body that the client sent malformed: cut short,
 * with a part header it cannot read, or without the boundary its content type names. They are fixed texts, which
 * quote nothing of the request.
 */
const MULTIPART_FAULTS: ReadonlySet<string> = new Set([
  'Unexpected end of form',
  'Unexpected end of file',
  'Malformed part header',
  'Multipart: Boundary not found',
  'Malformed content type',
]);

/**
 * The codes of multer for a limit that a field name, rather than the size of the upload, goes over: a file in a field
 * that no parameter takes, and a field name nested too deep or with an array index too large. A client fault, so a 400
 * rather than a 413.
 */
const FIELD_NAME_LIMITS: ReadonlySet<string> = new Set([
  'LIMIT_UNEXPECTED_FILE',
  'LIMIT_FIELD_NESTING',
  'LIMIT_FIELD_ARRAY_INDEX',
]);

/**
 * The media types between which the format of the errors that no action answers is negotiated, on a server with JSON
 * actions and other ones: JSON first, for the clients that accept anything or send no Accept header.
 */
const NEGOTIATED_TYPES = ['application/json', PROBLEM_JSON, 'text/plain'];

/**
 * Base driver functionality for all other drivers.
 * Abstract layer to organize controllers integration with different http server implementations.
 */
export abstract class BaseDriver {
  // -------------------------------------------------------------------------
  // Public Properties
  // -------------------------------------------------------------------------

  /**
   * Reference to the underlying framework app object. Each driver declares its type.
   */
  declare app: unknown;

  /**
   * Indicates if class-transformer should be used or not.
   */
  declare useClassTransformer: boolean;

  /**
   * Indicates if class-validator should be used or not.
   */
  declare enableValidation: boolean;

  /**
   * Global class transformer options passed to class-transformer's instanceToPlain, which turns the results of the
   * actions into the bodies of the responses.
   */
  declare instanceToPlainOptions?: ClassTransformOptions;

  /**
   * Global class-validator options passed during validate operation.
   */
  declare validationOptions: ValidatorOptions;

  /**
   * Global class transformer options passed to class-transformer's plainToInstance, which builds the class instances
   * of the parameters.
   */
  declare plainToInstanceOptions?: ClassTransformOptions;

  /**
   * The class-validator options with which the results of the actions are validated against their
   * `@ResponseSchema()`, from the `responseValidation` option; false when they are not validated.
   */
  responseValidation: false | ValidatorOptions = false;

  /**
   * Indicates if default routing-controllers error handler should be used or not.
   */
  declare isDefaultErrorHandlingEnabled: boolean;

  /**
   * Whether error responses carry the details of the errors that are not an HttpError, and their stacks: only when the
   * `development` option is true.
   */
  declare developmentMode: boolean;

  /**
   * Shapes the responses of the default error handler, if the options have one.
   */
  declare errorFormatter?: ErrorFormatter;

  /**
   * Receives the errors that come once a response is under way, from the `onLateError` option.
   */
  declare lateErrorHandler?: LateErrorHandler;

  /**
   * The value of the `WWW-Authenticate` header of the 401 error responses that have none of their own, from the
   * `authorizationChallenge` option.
   */
  declare authorizationChallenge?: string;

  /**
   * The format of the errors that no action answers, such as those of the global middlewares: 'json' on a server whose
   * actions are all JSON actions, as one of `@JsonController()` classes only, or that has none; 'text' on a server
   * without a JSON action; 'negotiated' on a server with both, where it follows the Accept header of the request. Set
   * when the controllers are registered.
   */
  unansweredErrorFormat: 'json' | 'text' | 'negotiated' = 'json';

  /**
   * Global application prefix, normalized by the server factory: empty, or a path such as '/api/v1' with a leading
   * slash and no trailing one.
   */
  routePrefix = '';

  /**
   * Special function used to check user authorization roles per request. It must return `true`, or a promise that
   * resolves to `true`, for the request to go on: any other value denies it.
   */
  declare authorizationChecker?: AuthorizationChecker;

  /**
   * Special function used to get currently authorized user.
   */
  declare currentUserChecker?: CurrentUserChecker;

  /**
   * The errors raised while their request was checked, before its action ran.
   */
  private readonly requestErrors = new WeakSet();

  // -------------------------------------------------------------------------
  // Public Methods
  // -------------------------------------------------------------------------

  /**
   * Marks an error as raised while its request was checked, before the action ran: by a middleware that runs before
   * the action, the authorizationChecker, the currentUserChecker or a parameter decorator. A 4xx status that such an
   * error carries describes the request, so the default error handler answers with it. Returns the error.
   */
  markRequestError(error: unknown): unknown {
    if (typeof error === 'object' && error !== null) this.requestErrors.add(error);
    return error;
  }

  /**
   * Tells why this driver cannot give a value to a parameter, if it cannot: the server then stops at startup with
   * every such parameter listed, instead of failing on each request.
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the drivers that override it read the parameter.
  findParamProblem(param: ParamMetadata): string | undefined {
    return undefined;
  }

  /**
   * Whether the request of an action has a body that nothing read: neither the body parser of the action, which reads
   * only the media types that it takes, nor a middleware. A JSON action that reads the parsed body answers such a
   * request with a 415, as does any action that reads its bytes too. A driver that cannot tell answers false.
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the drivers that override it read the request.
  isBodyUnread(action: Action): boolean {
    return false;
  }

  /**
   * Ends a result that no response takes, since an interceptor failed after the action returned it: a stream is
   * destroyed, and an async iterable closed. The failure of their clean-up goes to `onLateError`.
   */
  endResult(result: unknown, options: Action): void {
    endResult(result, error => {
      this.reportLateError(error, options);
    });
  }

  /**
   * Registers what must run after every route and global middleware of routing-controllers, such as a default error
   * handler that answers last. Called once, after the global 'after' middlewares.
   */
  registerErrorHandler(): void {
    // Most drivers answer errors where they happen.
  }

  // -------------------------------------------------------------------------
  // Protected Methods
  // -------------------------------------------------------------------------

  /**
   * Turns the result of an action into what the response sends. With class-transformer enabled and unless the action
   * sets `transformResponse: false`, an object becomes a plain object, with the `@ResponseClassTransformOptions()` of
   * the action or else the `instanceToPlainOptions` option, and the request of the action, `options`, as the `context`
   * of the transforms, and a `bigint` its decimal text; binary data, streams and the other primitive values stay as
   * they are.
   */
  protected transformResult(result: unknown, action: ActionMetadata, options: Action): unknown {
    const transform = responseTransformOf(action, this);
    const shouldTransform =
      transform !== undefined &&
      // An object, one without a prototype included, or a bigint, which gives its text: that text would be the target
      // of a redirect, whose template takes no other primitive value either.
      (Object(result) === result || (typeof result === 'bigint' && action.redirect === undefined)) &&
      !(result instanceof Uint8Array) && // binary data goes out as it is
      !isStream(result); // and so do streams, which instanceToPlain would turn into empty objects

    return shouldTransform ? instanceToPlain(result, { context: options, ...transform }) : result;
  }

  /**
   * Validates a result that goes out as JSON against the classes of the `@ResponseSchema()` of its action, with the
   * `responseValidation` option. The result is the one that `transformResult` gave, for the same request. Returns
   * undefined when there is nothing to validate, so that the drivers send the other results at once.
   */
  protected checkResponse(result: unknown, action: ActionMetadata, options: Action): Promise<void> | undefined {
    if (result === undefined || result === null || result instanceof Uint8Array || isStream(result)) return undefined;
    const check = this.responseCheck(action, options);
    return check === undefined ? undefined : validateResponse(result, action, check);
  }

  /**
   * Opens a result that goes out value by value, an async iterable or a stream that may hold objects, as the stream of
   * bytes to send, in the format of the media type of the response: the one of the action, else the one that a
   * middleware set, else JSON for a JSON action and bytes for another. Each value goes through `transformResult` on its
   * own, and an item of a JSON array through the validation of `checkResponse`. The promise settles once there is a
   * first value, and rejects with an error that comes before it, for the error handling of the action; the headers of
   * the format are then on the response of Node.js, `response`. Returns undefined when the result is no such iterable,
   * so that the drivers send the other results at once.
   *
   * @throws TypeError when the response is one of server-sent events, and the result holds none.
   */
  protected openValues(
    result: unknown,
    action: ActionMetadata,
    options: Action,
    response: ServerResponse,
  ): Promise<Readable> | undefined {
    if (action.redirect !== undefined || action.renderedTemplate !== undefined) return undefined;
    const contentType = action.contentType ?? response.getHeader('content-type');
    const mediaType = String(contentType ?? (action.isJsonTyped ? 'application/json' : 'application/octet-stream'));
    if (!givesValues(result)) {
      if (bareMediaType(mediaType) === EVENT_STREAM) checkWrittenEvents(result, nameOfAction(action));
      return undefined;
    }
    const check = isJsonMediaType(mediaType) ? this.responseCheck(action, options) : undefined;
    return openValues(result, {
      mediaType,
      action: nameOfAction(action),
      response,
      prepare: async (value, position) => {
        const sent = this.transformResult(value, action, options);
        if (check !== undefined) await validateResponse([sent], action, check, position);
        return sent;
      },
      stringify: value => this.jsonText(value, options),
      errorOf: error => this.errorOf(error),
      report: error => {
        this.reportLateError(error, options);
      },
    });
  }

  /**
   * The JSON of a value that goes out on its own: an item of a JSON array, a line of NDJSON or the data of an event. It
   * is undefined for a value that JSON leaves out, such as a function. A driver whose framework has settings for its
   * JSON overrides it to follow them, and receives the request of the action as `options` for that.
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- a hook: a driver that overrides it can read the request, which this one does not need.
  protected jsonText(value: unknown, options: Action): string | undefined {
    return JSON.stringify(value);
  }

  /**
   * The response of the default error handler to an error: the status of the error, a body with only what is safe to
   * send, in the format of the request, and the headers of the error; then, with an errorFormatter, the response it
   * makes of that one.
   */
  protected errorResponse(error: unknown, action: ActionMetadata | undefined, options: Action): ErrorResponse {
    const defaultResponse = (): ErrorResponse => this.defaultErrorResponse(error, action, options);
    if (this.errorFormatter === undefined) return defaultResponse();
    try {
      const response: unknown = this.errorFormatter(error, options, defaultResponse());
      if (isErrorResponse(response)) return response;
      // A promise, from an async formatter that JavaScript or a cast let through, comes too late to be the response.
      // Its rejection is caught, so that it never stops the process as an unhandled one.
      if (isPromiseLike(response)) response.then(undefined, () => undefined);
    } catch {
      // A formatter that fails gives no response; the default one is sent instead.
    }
    return defaultResponse();
  }

  /**
   * Whether the error of a request goes out as JSON, unless its response gives a media type: as its action's own
   * format, JSON or text. The errors that no action answers take the format of the actions of the server, and on a
   * server with both, JSON unless the Accept header of the request prefers text/plain.
   */
  protected isJsonError(action: ActionMetadata | undefined, options: Action): boolean {
    if (action !== undefined) return action.isJsonAction;
    if (this.unansweredErrorFormat === 'negotiated') return prefersJson(options.request);
    return this.unansweredErrorFormat === 'json';
  }

  /**
   * Whether the format of an error response follows the Accept header of its request, so that the response varies
   * with it: for the errors that no action answers, on a server with JSON actions and other ones.
   */
  protected isNegotiatedError(action: ActionMetadata | undefined): boolean {
    return action === undefined && this.unansweredErrorFormat === 'negotiated';
  }

  /**
   * How an error response is written: the media type, and whether the body goes out as JSON text. The `Content-Type`
   * of its headers gives the media type, and the body is then sent as written when it is a string, as JSON otherwise.
   * Without one, the body goes out as application/json in the JSON format of the request, a string as a JSON string,
   * and so does any body that is not a string; a string is otherwise sent as text/plain.
   */
  protected errorBodyFormat(
    response: ErrorResponse,
    action: ActionMetadata | undefined,
    options: Action,
  ): {
    /** The media type of the response, its `Content-Type`. */
    readonly contentType: string;
    /** Whether the body goes out as JSON text, rather than as the string it is. */
    readonly json: boolean;
  } {
    const contentType = headerValue(response.headers, 'content-type');
    if (contentType !== undefined && isMediaType(contentType)) {
      return { contentType, json: typeof response.body !== 'string' };
    }
    if (typeof response.body !== 'string' || this.isJsonError(action, options)) {
      return { contentType: 'application/json', json: true };
    }
    return { contentType: 'text/plain', json: false };
  }

  /**
   * The headers of an error response that the driver sets besides its Content-Type, in their order: those of the
   * response with a valid name and value, but the headers that frame the message, such as Content-Length.
   */
  protected errorResponseHeaders(response: ErrorResponse): [string, string][] {
    return responseHeaders(response.headers);
  }

  /**
   * The response to send when an error response cannot be written, such as a body with a cycle that JSON cannot
   * write: a generic 500 that says nothing about the cause.
   */
  protected serverErrorResponse(): ErrorResponse {
    return { status: 500, body: problemDetails(500, 'InternalServerError'), headers: { 'Content-Type': PROBLEM_JSON } };
  }

  /**
   * The JSON body of an error response, a problem details object of RFC 9457. An HttpError, from either build of the
   * library, with a status from 400 to 599 gives what the `toJSON()` of its class returns, if it defines one, else its
   * problem details, and never its other fields. A client error, with its 4xx status, gives its name, and its
   * message when it is for the client. Anything else is a fault of the server whose details stay on the server: a
   * generic 500. Development mode adds the stack, and gives the name and message of any error.
   */
  protected jsonErrorBody(error: unknown): unknown {
    if (isAnsweredHttpError(error)) {
      const body = httpErrorBody(error);
      if (!this.developmentMode || !isJsonObject(body)) return body;
      return { ...body, stack: error.stack };
    }
    if (this.developmentMode && isErrorLike(error)) {
      return { ...problemDetails(this.errorStatus(error), error.name, error.message), stack: error.stack };
    }
    const clientStatus = this.clientErrorStatus(error);
    if (clientStatus !== undefined) {
      const { name, message } = clientErrorParts(error as object);
      return problemDetails(clientStatus, name, message);
    }
    return this.serverErrorResponse().body;
  }

  /**
   * The text body of an error response: the message of an HttpError, else its name; the message for the client of a
   * client error, else the reason phrase of its status, else its name; and a generic text for anything else, unless
   * development mode gives the stack of an error.
   */
  protected textErrorBody(error: unknown): string {
    if (this.developmentMode && isErrorLike(error)) {
      return typeof error.stack === 'string' ? error.stack : `${error.name}: ${error.message}`;
    }
    if (isAnsweredHttpError(error)) return error.message === '' ? error.name : error.message;
    const clientStatus = this.clientErrorStatus(error);
    if (clientStatus === undefined) return 'Internal Server Error';
    const { name, message } = clientErrorParts(error as object);
    return message ?? statusTitle(clientStatus) ?? name;
  }

  /**
   * The headers of the response to an error with a status: those of an HttpError, but the ones that the response
   * cannot take from an error (`httpErrorHeaders`); the `Allow`, `Retry-After` and `WWW-Authenticate` of a client error
   * whose message is for the client, such as those of `context.throw()` on Koa; and, for a 401 without a
   * `WWW-Authenticate`, the challenge of the `authorizationChallenge` option.
   */
  protected errorHeaders(error: unknown, status: number): Record<string, string> {
    const { headers, expose } = (typeof error === 'object' && error !== null ? error : {}) as {
      headers?: unknown;
      expose?: unknown;
    };
    let own: Record<string, string> = {};
    if (isAnsweredHttpError(error)) own = httpErrorHeaders(headers);
    else if (expose === true && this.clientErrorStatus(error) !== undefined) own = clientErrorHeaders(headers);
    if (
      status === 401 &&
      this.authorizationChallenge !== undefined &&
      headerValue(own, 'www-authenticate') === undefined
    ) {
      own['WWW-Authenticate'] = this.authorizationChallenge;
    }
    return own;
  }

  /**
   * Reports an error that came once the response was under way, which no response can carry, to the `onLateError`
   * option. Its failure, thrown or as a rejected promise, is caught: the response is already out.
   */
  protected reportLateError(error: unknown, options: Action): void {
    // A handler that JavaScript or a cast let be async gives a promise.
    const handler: ((error: unknown, action: Action) => unknown) | undefined = this.lateErrorHandler;
    if (handler === undefined) return;
    try {
      const result = handler(error, options);
      if (isPromiseLike(result)) result.then(undefined, () => undefined);
    } catch {
      // Nothing to answer: the response is already out.
    }
  }

  /**
   * The error to handle for a failure: a failure without a reason, such as `Promise.reject()` or `throw null`, becomes
   * an InternalServerError, so that every driver answers it as a 500 like any other fault.
   */
  protected errorOf(error: unknown): unknown {
    if (error === undefined || error === null || error === false || error === 0 || error === '') {
      return new InternalServerError('Internal Server Error');
    }
    return error;
  }

  /**
   * The status of an error response, decided the same way by every driver: the code of an HttpError, from either
   * build of the library, when it is the status of an error, from 400 to 599; the 4xx status of a client error; 500
   * for anything else, whatever fields it carries.
   */
  protected errorStatus(error: unknown): number {
    if (isAnsweredHttpError(error)) return error.httpCode;
    return this.clientErrorStatus(error) ?? 500;
  }

  /**
   * The 4xx status of a client error: an error that is not an HttpError, with a status from 400 to 499 in `status`,
   * else in `statusCode`, that either says its message is for the client (`expose: true`, as http-errors and Koa's
   * `context.throw()` set it), or was raised while its request was checked, as the 401 of express-jwt or passport in
   * a middleware. The other errors of an action keep the 500 of a fault of the server: a 4xx status on them may come
   * from a request that the action sent, such as the one axios puts on its errors, and describe another server.
   */
  protected clientErrorStatus(error: unknown): number | undefined {
    if (error instanceof HttpError || typeof error !== 'object' || error === null) return undefined;
    const status = statusOf(error);
    if (status === undefined || status < 400 || status > 499) return undefined;
    if ((error as { expose?: unknown }).expose === true || this.requestErrors.has(error)) return status;
    return undefined;
  }

  /**
   * The default response to an error: its status, its headers, and its body in the format of the request. A JSON body
   * that is an object, a problem details object, is sent as application/problem+json.
   */
  private defaultErrorResponse(error: unknown, action: ActionMetadata | undefined, options: Action): ErrorResponse {
    const status = this.errorStatus(error);
    const headers = this.errorHeaders(error, status);
    const json = this.isJsonError(action, options);
    const body = json ? this.jsonErrorBody(error) : this.textErrorBody(error);
    const allHeaders = json && isJsonObject(body) ? { 'Content-Type': PROBLEM_JSON, ...headers } : headers;
    return Object.keys(allHeaders).length === 0 ? { status, body } : { status, body, headers: allHeaders };
  }

  /**
   * How the results of an action are validated for a request: undefined without the `responseValidation` option, or
   * without a class to match.
   */
  private responseCheck(action: ActionMetadata, context: Action): ResponseCheck | undefined {
    const validation = this.responseValidation;
    if (validation === false) return undefined;
    const classes = responseClassesOf(action);
    return classes && { classes, validation, transform: responseTransformOf(action, this), context };
  }

  /**
   * Checks the authorization of a request to an action with the authorizationChecker: a denied request rejects with an
   * AuthorizationRequiredError when the action needs no role, an AccessDeniedError otherwise. Only `true` allows the
   * request: any other value denies it, so that a checker that returns the wrong thing, such as a user object or the
   * string 'false', fails closed.
   */
  protected async authorize(actionMetadata: ActionMetadata, action: Action): Promise<void> {
    // The startup check guarantees a checker for every action with @Authorized().
    if (this.authorizationChecker === undefined) throw new AuthorizationCheckerNotDefinedError();
    // Typed as unknown: JavaScript code, or a cast, can return anything.
    const allowed: unknown = await this.authorizationChecker(action, actionMetadata.authorizedRoles);
    if (allowed !== true) {
      throw actionMetadata.authorizedRoles.length === 0 ? new AuthorizationRequiredError() : new AccessDeniedError();
    }
  }

  /**
   * Turns the error of a body parser into an HttpError, so that it is answered by the error handling of the action
   * in the action's format. The parsers flag the faults of the request with a 4xx `status`; their messages, which can
   * quote the body, are not passed on. A failure without a status is a fault of the request too, as body-parser takes
   * it: zlib and brotli raise such failures for a compressed body that cannot be decompressed, corrupt, cut short or
   * with bytes after its end. An error with another status, such as the 500 of a request stream that a middleware gave
   * an encoding, is returned as it is.
   */
  protected requestBodyError(error: unknown): unknown {
    const status = statusOf(error);
    if (status === undefined || status === 400) return new BadRequestError('The request body cannot be parsed.');
    if (status === 413) return new PayloadTooLargeError('The request body is too large.');
    if (status < 400 || status > 499) return error;
    return new HttpError(status, 'The request body cannot be read.');
  }

  /**
   * Turns an error of multer into an HttpError: a limit of size or count exceeded is a 413, any other fault of the
   * upload a 400, a field name nested too deep or with an array index too large and a multipart body that busboy cannot
   * read included. Errors of other kinds, such as those of a storage engine, are returned as they are.
   */
  protected uploadError(error: unknown): unknown {
    // busboy, which multer runs, has no error class: its faults of the request are known by their fixed messages.
    if (error instanceof Error && MULTIPART_FAULTS.has(error.message)) {
      return new BadRequestError(`The upload is not valid: ${error.message}.`);
    }
    if (!(error instanceof Error) || error.name !== 'MulterError') return error;
    const code = (error as Error & { code?: unknown }).code;
    // multer's messages are fixed texts, such as 'File too large'; the field name stays out of the response.
    if (typeof code === 'string' && code.startsWith('LIMIT_') && !FIELD_NAME_LIMITS.has(code)) {
      return new PayloadTooLargeError(`The upload is over a limit: ${error.message}.`);
    }
    return new BadRequestError(`The upload is not valid: ${error.message}.`);
  }

  /**
   * Initializes the things driver needs before routes and middleware registration.
   */
  abstract initialize(): void;

  /**
   * Registers given middleware.
   */
  abstract registerMiddleware(middleware: MiddlewareMetadata, options: RoutingControllersOptions): void;

  /**
   * Registers action in the driver.
   */
  abstract registerAction(action: ActionMetadata, executeCallback: (options: Action) => Promise<unknown>): void;

  /**
   * Registers all routes in the framework.
   */
  abstract registerRoutes(): void;

  /**
   * Gets param from the request: undefined when the request has no value for it, such as a missing body.
   */
  abstract getParamFromRequest(actionOptions: Action, param: ParamMetadata): unknown;

  /**
   * Defines an algorithm of how to handle error during executing controller action. The action metadata is undefined
   * for the errors of global middlewares.
   */
  abstract handleError(error: unknown, action: ActionMetadata | undefined, options: Action): unknown;

  /**
   * Defines an algorithm of how to handle success result of executing controller action.
   * The result goes back to the framework: the koa driver returns the promise of the next middleware.
   */
  abstract handleSuccess(result: unknown, action: ActionMetadata, options: Action): unknown;
}

/**
 * Whether a value is an error, such as an Error or an instance of its subclasses, also from another realm: the stack,
 * name and message of such a value are its own, not data that the application attached to it.
 */
function isErrorLike(value: unknown): value is Error {
  return Object.prototype.toString.call(value) === '[object Error]';
}

/**
 * Whether an error is an HttpError, from either build of the library, whose code is the status of an error, which the
 * default error handler answers with its code and its message. An HttpError with another code, such as a 200 or a
 * 302, would send an error as a success or as a redirect: it is answered as a fault of the server.
 */
function isAnsweredHttpError(error: unknown): error is HttpError {
  return error instanceof HttpError && isErrorStatus(error.httpCode);
}

/**
 * The JSON body of an HttpError: what the toJSON() of its class returns, if it defines one, else its problem details.
 * A toJSON() that throws gives the problem details too.
 */
function httpErrorBody(error: HttpError): unknown {
  try {
    const toJSON = (error as { toJSON?: unknown }).toJSON;
    return typeof toJSON === 'function' ? (toJSON.call(error) as unknown) : error.toProblemDetails();
  } catch {
    // A toJSON() that throws, or a toProblemDetails() that JavaScript replaced with something that is no function.
    return problemDetails(error.httpCode, error.name, error.message);
  }
}

/**
 * The name of a client error, and its message when the error says it is for the client. The message of an error
 * that does not say so may quote the request, as the router's error for a parameter that is not valid
 * percent-encoding does.
 */
function clientErrorParts(error: object): { name: string; message?: string } {
  const { name, message, expose } = error as { name?: unknown; message?: unknown; expose?: unknown };
  return {
    name: typeof name === 'string' && name !== '' ? name : 'Error',
    ...(expose === true && typeof message === 'string' && message !== '' ? { message } : {}),
  };
}

/**
 * Whether what an errorFormatter returned is a response that can be sent: an object with the status of an error, and
 * its headers, if any, in an object.
 */
function isErrorResponse(value: unknown): value is ErrorResponse {
  if (typeof value !== 'object' || value === null) return false;
  const { status, headers } = value as { status?: unknown; headers?: unknown };
  return isErrorStatus(status) && (headers === undefined || isJsonObject(headers));
}

/**
 * Whether a Content-Type is a media type, such as `application/vnd.api+json; charset=utf-8`, which both drivers send
 * as written.
 */
function isMediaType(contentType: string): boolean {
  return isHeaderValue(contentType) && /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+(?:\s*;.*)?$/s.test(contentType);
}

/**
 * Whether a request takes a JSON error rather than a text one: unless its Accept header prefers text/plain, JSON,
 * which RFC 9457 allows to send even to a client that did not ask for it.
 */
function prefersJson(request: unknown): boolean {
  const accepts = (request as { accepts?: unknown } | undefined)?.accepts;
  if (typeof accepts !== 'function') return true;
  return (accepts as (types: string[]) => unknown).call(request, NEGOTIATED_TYPES) !== 'text/plain';
}

function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { status, statusCode } = error as { status?: unknown; statusCode?: unknown };
  if (isStatusCode(status)) return status;
  if (isStatusCode(statusCode)) return statusCode;
  return undefined;
}
