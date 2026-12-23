import type { ClassTransformOptions } from '@kken94/class-transformer';
import type { ValidatorOptions } from '@kken94/class-validator';
import type { AuthorizationChecker } from './authorization-checker.type.js';
import type { AnyClass } from './class-constructor.type.js';
import type { CurrentUserChecker } from './current-user-checker.type.js';
import type { ErrorFormatter } from './error-formatter.type.js';
import type { LateErrorHandler } from './late-error-handler.type.js';

/**
 * Routing controller initialization options.
 */
export interface RoutingControllersOptions {
  /**
   * Global route prefix, for example '/api'. It applies to every route and to the global middlewares, on both drivers.
   * It is normalized once: 'api/v1', '/api/v1/' and '/api//v1' all mean '/api/v1'. It must be a plain path: route
   * parameters, wildcards and patterns stop the server at startup.
   */
  routePrefix?: string;

  /**
   * The controllers to register, in the order their routes are registered: when two routes match a request, the one
   * of the controller listed first answers. Only listed controllers are registered; an omitted or empty list registers
   * none. A class without `@Controller()` or `@JsonController()` of its own, such as a base class, stops the server at
   * startup.
   */
  controllers?: readonly AnyClass[];

  /**
   * The global middlewares (classes decorated with `@Middleware()`) to register. Only listed middlewares are
   * registered; an omitted or empty list registers none. A class without the decorator stops the server at startup.
   * Middlewares attached with `@UseBefore()` and `@UseAfter()` need no listing.
   */
  middlewares?: readonly AnyClass[];

  /**
   * The global interceptors (classes decorated with `@Interceptor()`) to register. Only listed interceptors are
   * registered; an omitted or empty list registers none. A class without the decorator stops the server at startup.
   * Interceptors attached with `@UseInterceptor()` need no listing.
   */
  interceptors?: readonly AnyClass[];

  /**
   * Indicates if class-transformer should be used to perform serialization / deserialization.
   */
  classTransformer?: boolean;

  /**
   * Global class transformer options passed to class-transformer's instanceToPlain, which turns the results of the
   * actions into the bodies of the responses. Their `context` is the action of the request, unless they give another.
   * The validation of the responses and the OpenAPI document follow them, such as their naming policy.
   */
  instanceToPlainOptions?: ClassTransformOptions;

  /**
   * Global class transformer options passed to class-transformer's plainToInstance, which builds the class instances
   * of the parameters. The `transform` option of a parameter replaces them. Their `context` is the action of the
   * request, unless they give another. The conversion of the strings of a query and the like, the errors and the
   * OpenAPI document follow them, such as their naming policy.
   */
  plainToInstanceOptions?: ClassTransformOptions;

  /**
   * Indicates if class-validator should be used to auto validate objects injected into params.
   * You can also directly pass validator options to enable validator with a given options: the `validate` options of
   * a parameter are merged over them. class-validator's defaults apply to what neither sets: `forbidUnknownValues`
   * is true, and the errors of a 400 response carry the invalid `value` but not the `target` object
   * (`validationError: { target: true }` adds it back, `validationError: { value: false }` removes the values). The
   * errors of the headers, the cookies, the session and the state leave out the values and the targets, whatever this
   * option says: only the `validate` option of the parameter brings them back. `context` is the action of the request,
   * and `propertyPath` and `properties` give the names that the client sent and leave out what the request cannot fill:
   * each of them gives way to the one that you give.
   */
  validation?: boolean | ValidatorOptions;

  /**
   * Validates the result of each action that goes out as JSON against the classes of its `@ResponseSchema()` for the
   * status of its success, with class-validator: true, or the options of class-validator, such as
   * `{ whitelist: true, forbidNonWhitelisted: true }` to also refuse the properties that the classes do not declare.
   * A result that matches none of them is a fault of the server: the client gets the generic 500, and the
   * `errorFormatter` receives a `ResponseValidationError`. Off by default: each result is then converted and
   * validated once more, which costs time.
   */
  responseValidation?: boolean | ValidatorOptions;

  /**
   * Development mode: error responses then carry the stack of errors, and the name and message of the errors that
   * are not an HttpError, which otherwise give a generic 500. False unless set to true; NODE_ENV does not change it.
   * Never turn it on for a server that clients outside development reach.
   */
  development?: boolean;

  /**
   * Indicates if default routing-controller's error handler is enabled or not.
   * Enabled by default.
   */
  defaultErrorHandler?: boolean;

  /**
   * Shapes the responses of the default error handler: it receives the error, the request and the default response,
   * and returns the response to send. It runs only with the default error handler on.
   */
  errorFormatter?: ErrorFormatter;

  /**
   * Receives the errors that come once a response is under way, after its headers were sent, which no response can
   * carry anymore, such as the failure of a stream after its first byte on Express: the place to log them. It runs
   * only with the default error handler on, which then closes a response cut short on Express, but for the failure of
   * the clean-up of an async iterable, which no other handler receives. On Koa, a stream that fails is Koa's own: Koa
   * closes the connection and emits `error` on the application, which `app.on('error')` receives.
   */
  onLateError?: LateErrorHandler;

  /**
   * The `WWW-Authenticate` header of the 401 error responses that have none of their own, such as those of the
   * `AuthorizationRequiredError` of `@Authorized()`: the challenge of the scheme that clients must use, such as
   * `'Bearer realm="api"'`. RFC 9110 requires one in every 401.
   */
  authorizationChallenge?: string;

  /**
   * Special function used to check user authorization roles per request.
   * Must return true or promise with boolean true resolved for authorization to succeed.
   */
  authorizationChecker?: AuthorizationChecker;

  /**
   * Special function used to get currently authorized user.
   */
  currentUserChecker?: CurrentUserChecker;

  /**
   * Default settings
   */
  defaults?: {
    /**
     * If set, all null responses will return specified status code by default
     */
    nullResultCode?: number;

    /**
     * If set, all undefined responses will return specified status code by default
     */
    undefinedResultCode?: number;

    /**
     * Default param options
     */
    paramOptions?: {
      /**
       * If true, all non-set parameters will be required by default
       */
      required?: boolean;
    };
  };
}
