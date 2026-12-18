import { prependRoute, withLeadingSlash } from '../utils/route.util.js';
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
   * Full route to this action (includes controller base route).
   */
  declare fullRoute: string | RegExp;

  /**
   * Indicates if this action uses Body.
   */
  declare isBodyUsed: boolean;

  /**
   * Indicates if this action uses Uploaded File.
   */
  declare isFileUsed: boolean;

  /**
   * Indicates if this action uses Uploaded Files.
   */
  declare isFilesUsed: boolean;

  /**
   * Indicates if controller of this action is json-typed.
   */
  declare isJsonTyped: boolean;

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
   * The options of the body parser that the `@Body()` and `@BodyParam()` decorators of the action give, merged in the
   * order of its parameters.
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
  // Static Methods
  // -------------------------------------------------------------------------

  /**
   * Puts a base route, such as the route of a controller, in front of a route. A base route without any slash gets a
   * leading one. A regular expression route becomes one anchored expression that keeps its flags, except g and y,
   * with the base route matched literally.
   */
  static appendBaseRoute(baseRoute: string, route: RegExp | string): string | RegExp {
    return prependRoute(withLeadingSlash(baseRoute), route);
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
    const contentTypeHandler = responseHandlers.find(handler => handler.type === 'content-type');
    const bodyParams = this.params.filter(param => param.type === 'body' || param.type === 'body-param');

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
    this.isFilesUsed = this.params.some(param => param.type === 'files');
    this.isFileUsed = this.params.some(param => param.type === 'file');
    this.isJsonTyped =
      contentTypeHandler !== undefined
        ? String(contentTypeHandler.value).includes('json')
        : this.controllerMetadata.type === 'json';
    this.fullRoute = this.buildFullRoute();
    this.headers = this.buildHeaders(responseHandlers);

    this.isAuthorizedUsed = this.controllerMetadata.isAuthorizedUsed || authorizedHandler !== undefined;
    this.authorizedRoles = [...this.controllerMetadata.authorizedRoles, ...rolesOf(authorizedHandler)];
  }

  // -------------------------------------------------------------------------
  // Public Methods
  // -------------------------------------------------------------------------

  /**
   * The route the drivers register for this action: the full route under the normalized global prefix. A regular
   * expression route is composed once, from the prefix, the controller route and its own expression.
   */
  fullRouteWithPrefix(routePrefix: string): string | RegExp {
    return prependRoute(`${routePrefix}${withLeadingSlash(this.controllerMetadata.route ?? '')}`, this.route ?? '');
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
   * Builds the full route of the action, from the base route of its controller, with its leading slash, and its own.
   */
  private buildFullRoute(): string | RegExp {
    return ActionMetadata.appendBaseRoute(this.controllerMetadata.route ?? '', this.route ?? '');
  }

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
