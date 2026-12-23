import { composeRoute } from '../utils/route.util.js';
import type { Action } from '../interfaces/action.interface.js';
import type { ActionMetadataArgs } from '../interfaces/metadata-args/action-metadata-args.interface.js';
import type { ActionType } from '../interfaces/action-type.type.js';
import type { ClassTransformOptions } from '@kken94/class-transformer';
import type { ControllerMetadata } from './controller-metadata.js';
import type { InterceptorMetadata } from './interceptor-metadata.js';
import type { ParamMetadata } from './param-metadata.js';
import type { ResponseHandlerMetadata } from './response-handler-metadata.js';
import type { HandlerOptions } from '../interfaces/decorator-options/handler-options.interface.js';
import type { RoutingControllersOptions } from '../interfaces/routing-controllers-options.interface.js';
import type { UseMetadata } from './use-metadata.js';
import type { OpenApiMetadataArgs } from '../interfaces/metadata-args/open-api-metadata-args.interface.js';
import type { AnyClass, ClassConstructor } from '../interfaces/class-constructor.type.js';
import { isJsonMediaType } from '../utils/media-type.util.js';
import { headerValue } from '../utils/error-headers.util.js';
import { rolesOf } from '../utils/roles.util.js';

/**
 * Action metadata.
 */
export class ActionMetadata {
  // -------------------------------------------------------------------------
  // Properties
  // -------------------------------------------------------------------------

  /**
   * Action's controller.
   */
  controllerMetadata: ControllerMetadata;

  /**
   * Action's parameters.
   */
  declare params: ParamMetadata[];

  /**
   * Action's use metadatas.
   */
  declare uses: UseMetadata[];

  /**
   * Action's use interceptors.
   */
  declare interceptors: InterceptorMetadata[];

  /**
   * The `@ResponseSchema()` and `@OpenAPI()` entries of the action, which `@kken94/routing-controllers/openapi` reads.
   */
  declare openApis: OpenApiMetadataArgs[];

  /**
   * The controller class, which creates the instance whose method runs: for an inherited action, the subclass.
   */
  target: AnyClass;

  /**
   * Object's method that will be executed on this action.
   */
  method: string;

  /**
   * The options of the action: those of its decorator over those of its controller's decorator, which the metadata
   * builder merges. An action created without options has none.
   */
  options: HandlerOptions;

  /**
   * Action type represents http method used for the registered route. Can be one of the value defined in ActionTypes
   * class.
   */
  type: ActionType;

  /**
   * Route to be registered for the action.
   */
  route?: string | RegExp;

  /**
   * Full route to this action, without the global prefix: `fullRouteWithPrefix('')`. The drivers register the route
   * with the prefix.
   */
  declare fullRoute: string | RegExp;

  /**
   * Whether this action reads the request body, parsed or as bytes.
   */
  declare isBodyUsed: boolean;

  /**
   * Whether a parameter of this action comes from the parsed body, as that of `@Body()`. An action that reads the body
   * without parsing it takes any media type.
   */
  declare isBodyParsed: boolean;

  /**
   * Whether this action reads the bytes of the request body, with `@RawBody()`.
   */
  declare isRawBodyUsed: boolean;

  /**
   * Indicates if this action uses Uploaded File.
   */
  declare isFileUsed: boolean;

  /**
   * Indicates if this action uses Uploaded Files.
   */
  declare isFilesUsed: boolean;

  /**
   * The Content-Type of the successful responses of this action, if a decorator gives it: `@ContentType()`, or
   * `@Header()` with its name in any letter case.
   */
  declare contentType?: string;

  /**
   * Whether the result of this action goes out as JSON: when its `contentType` is a JSON type, or without one, when its
   * controller is a `@JsonController()`.
   */
  declare isJsonTyped: boolean;

  /**
   * Whether this is a JSON action: one of a `@JsonController()`, or one whose `contentType` is a JSON type. It reads
   * JSON bodies, and answers its errors as JSON, whatever its successful response is, such as a CSV file.
   */
  declare isJsonAction: boolean;

  /**
   * Indicates if this action uses Authorized decorator.
   */
  declare isAuthorizedUsed: boolean;

  /**
   * Class-transformer options for the action response content, if the action has `@ResponseClassTransformOptions()`.
   */
  declare responseClassTransformOptions?: ClassTransformOptions;

  /**
   * Http code, or error class, to be used on undefined action returned content, if any.
   */
  declare undefinedResultCode?: number | ClassConstructor<Error>;

  /**
   * Http code, or error class, to be used on null action returned content, if any.
   */
  declare nullResultCode?: number | ClassConstructor<Error>;

  /**
   * Http code to be set on successful response, if the action has `@HttpCode()`.
   */
  declare successHttpCode?: number;

  /**
   * Specifies redirection url for this action, if the action has `@Redirect()`.
   */
  declare redirect?: string;

  /**
   * Rendered template to be used for this controller action, if the action has `@Render()`.
   */
  declare renderedTemplate?: string;

  /**
   * Response headers to be set.
   */
  declare headers: Record<string, string>;

  /**
   * The options of the body parser that the `@Body()`, `@BodyParam()` and `@RawBody()` decorators of the action give,
   * merged in the order of its parameters.
   */
  declare bodyExtraOptions: object;

  /**
   * Roles set by the `@Authorized()` decorator: those of the controller, then those of the action.
   */
  declare authorizedRoles: string[];

  /**
   * Options given to the server factory, for the defaults of the result codes.
   */
  private globalOptions: RoutingControllersOptions;

  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  constructor(
    controllerMetadata: ControllerMetadata,
    args: ActionMetadataArgs,
    globalOptions: RoutingControllersOptions,
  ) {
    this.globalOptions = globalOptions;
    this.controllerMetadata = controllerMetadata;
    this.route = args.route;
    this.target = args.target;
    this.method = args.method;
    this.options = args.options ?? {};
    this.type = args.type;
  }

  // -------------------------------------------------------------------------
  // Public Methods
  // -------------------------------------------------------------------------

  /**
   * Builds everything action metadata needs.
   * Action metadata can be used only after its build.
   */
  build(responseHandlers: ResponseHandlerMetadata[]): void {
    const classTransformerResponseHandler = responseHandlers.find(
      handler => handler.type === 'response-class-transform-options',
    );
    const undefinedResultHandler = responseHandlers.find(handler => handler.type === 'on-undefined');
    const nullResultHandler = responseHandlers.find(handler => handler.type === 'on-null');
    const successCodeHandler = responseHandlers.find(handler => handler.type === 'success-code');
    const redirectHandler = responseHandlers.find(handler => handler.type === 'redirect');
    const renderedTemplateHandler = responseHandlers.find(handler => handler.type === 'rendered-template');
    const authorizedHandler = responseHandlers.find(handler => handler.type === 'authorized');
    const bodyParams = this.params.filter(param => param.readsBody || param.type === 'raw-body');

    // The value of each response handler has the type that the signature of its decorator accepts.
    if (classTransformerResponseHandler) {
      this.responseClassTransformOptions = classTransformerResponseHandler.value as ClassTransformOptions;
    }

    this.undefinedResultCode = undefinedResultHandler
      ? (undefinedResultHandler.value as number | ClassConstructor<Error>)
      : this.globalOptions.defaults?.undefinedResultCode;

    this.nullResultCode = nullResultHandler
      ? (nullResultHandler.value as number | ClassConstructor<Error>)
      : this.globalOptions.defaults?.nullResultCode;

    if (successCodeHandler) this.successHttpCode = successCodeHandler.value as number;
    if (redirectHandler) this.redirect = redirectHandler.value as string;
    if (renderedTemplateHandler) this.renderedTemplate = renderedTemplateHandler.value as string;

    this.bodyExtraOptions = Object.assign({}, ...bodyParams.map(param => param.extraOptions)) as object;
    this.isBodyUsed = bodyParams.length > 0;
    this.isBodyParsed = bodyParams.some(param => param.readsBody);
    this.isRawBodyUsed = bodyParams.some(param => param.type === 'raw-body');
    this.isFilesUsed = this.params.some(param => param.type === 'files');
    this.isFileUsed = this.params.some(param => param.type === 'file');
    this.fullRoute = this.fullRouteWithPrefix('');
    this.headers = this.buildHeaders(responseHandlers);
    this.contentType = headerValue(this.headers, 'content-type');
    const isOfJsonController = this.controllerMetadata.type === 'json';
    this.isJsonTyped = this.contentType === undefined ? isOfJsonController : isJsonMediaType(this.contentType);
    this.isJsonAction = this.isJsonTyped || isOfJsonController;

    this.isAuthorizedUsed = this.controllerMetadata.isAuthorizedUsed || authorizedHandler !== undefined;
    this.authorizedRoles = [...this.controllerMetadata.authorizedRoles, ...rolesOf(authorizedHandler)];
  }

  // -------------------------------------------------------------------------
  // Public Methods
  // -------------------------------------------------------------------------

  /**
   * The route the drivers register for this action, and the OpenAPI document describes: the normalized global prefix,
   * the base route of the controller and the route of the action. In front of a route that starts with a slash, the
   * base route loses its trailing slashes, so that '/users/' gives '/users/list' with '/list', and answers '/users/42'
   * with `/^\/(\d+)$/`. In front of any other route, a base route that ends with slashes keeps one: '/users/' and ''
   * give '/users/'. A base route without a leading slash gets one when it has no other slash, but those at its end. A
   * route that composes to nothing is '/'.
   *
   * A regular expression route becomes one anchored expression, with the prefix and the base route matched as plain
   * text: it never answers a path glued to the prefix, such as '/apiusers' under '/api', where the global middlewares
   * do not run. Without a prefix or a base route in front, its pattern is kept as written. Either way it keeps its
   * flags, except g and y.
   */
  fullRouteWithPrefix(routePrefix: string): string | RegExp {
    return composeRoute(routePrefix, this.controllerMetadata.route, this.route);
  }

  /**
   * Calls action method.
   * Action method is an action defined in a user controller.
   */
  callMethod(params: unknown[], action: Action): unknown {
    const controllerInstance = this.controllerMetadata.getInstance(action);
    // The method is the one the action decorator was applied to.
    const method = controllerInstance[this.method] as (...args: unknown[]) => unknown;
    return method.apply(controllerInstance, params);
  }

  // -------------------------------------------------------------------------
  // Private Methods
  // -------------------------------------------------------------------------

  /**
   * Builds action response headers.
   */
  private buildHeaders(responseHandlers: ResponseHandlerMetadata[]): Record<string, string> {
    const contentTypeHandler = responseHandlers.find(handler => handler.type === 'content-type');
    const locationHandler = responseHandlers.find(handler => handler.type === 'location');

    const headers: Record<string, string> = {};
    if (locationHandler) headers.Location = locationHandler.value as string;

    if (contentTypeHandler) headers['Content-type'] = contentTypeHandler.value as string;

    for (const handler of responseHandlers) {
      if (handler.type === 'header') headers[handler.value as string] = handler.secondaryValue as string;
    }

    return headers;
  }
}
