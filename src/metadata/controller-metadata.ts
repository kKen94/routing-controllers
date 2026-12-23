import type { ActionMetadata } from './action-metadata.js';
import type { ControllerMetadataArgs } from '../interfaces/metadata-args/controller-metadata-args.interface.js';
import type { UseMetadata } from './use-metadata.js';
import { getFromContainer } from '../container/container.js';
import type { ControllerOptions } from '../interfaces/decorator-options/controller-options.interface.js';
import type { ResponseHandlerMetadata } from './response-handler-metadata.js';
import type { InterceptorMetadata } from './interceptor-metadata.js';
import type { Action } from '../interfaces/action.interface.js';
import type { AnyClass, ClassConstructor } from '../interfaces/class-constructor.type.js';
import type { OpenApiMetadataArgs } from '../interfaces/metadata-args/open-api-metadata-args.interface.js';
import { rolesOf } from '../utils/roles.util.js';

/**
 * Controller metadata.
 */
export class ControllerMetadata {
  // -------------------------------------------------------------------------
  // Properties
  // -------------------------------------------------------------------------

  /**
   * Controller actions.
   */
  declare actions: ActionMetadata[];

  /**
   * Indicates object which is used by this controller.
   */
  target: AnyClass;

  /**
   * The base route of the actions of this controller, behind the prefixes that `@RoutePrefix()` gives to its class and
   * to its ancestors.
   */
  route?: string;

  /**
   * Controller type. Can be default or json-typed. Json-typed controllers operate with json requests and responses.
   */
  type: 'default' | 'json';

  /**
   * Options that apply to all controller actions.
   */
  options?: ControllerOptions;

  /**
   * Middleware "use"-s applied to a whole controller.
   */
  declare uses: UseMetadata[];

  /**
   * Middleware "use"-s applied to a whole controller.
   */
  declare interceptors: InterceptorMetadata[];

  /**
   * The `@ResponseSchema()` and `@OpenAPI()` entries of the controller class, which apply to each of its actions and
   * which `@kken94/routing-controllers/openapi` reads.
   */
  declare openApis: OpenApiMetadataArgs[];

  /**
   * Indicates if this action uses Authorized decorator.
   */
  declare isAuthorizedUsed: boolean;

  /**
   * Roles set by the `@Authorized()` decorator.
   */
  declare authorizedRoles: string[];

  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  constructor(args: ControllerMetadataArgs) {
    this.target = args.target;
    this.route = args.route;
    this.type = args.type;
    this.options = args.options;
  }

  // -------------------------------------------------------------------------
  // Accessors
  // -------------------------------------------------------------------------

  /**
   * Gets instance of the controller.
   * @param action Details around the request session
   */
  getInstance(action: Action): Record<string, unknown> {
    return getFromContainer(this.target as ClassConstructor<Record<string, unknown>>, action);
  }

  // -------------------------------------------------------------------------
  // Public Methods
  // -------------------------------------------------------------------------

  /**
   * Builds everything controller metadata needs.
   * Controller metadata should be used only after its build.
   */
  build(responseHandlers: ResponseHandlerMetadata[]): void {
    const authorizedHandler = responseHandlers.find(handler => handler.type === 'authorized' && !handler.method);
    this.isAuthorizedUsed = authorizedHandler !== undefined;
    this.authorizedRoles = rolesOf(authorizedHandler);
  }
}
