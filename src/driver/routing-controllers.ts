import type { Action } from '../interfaces/action.interface.js';
import { ActionParameterHandler } from './action-parameter-handler.js';
import { getFromContainer } from '../container/container.js';
import type { AnyClass, ClassConstructor } from '../interfaces/class-constructor.type.js';
import type { BaseDriver } from './base-driver.js';
import type { InterceptorInterface } from '../interfaces/interceptor.interface.js';
import { MetadataBuilder } from '../metadata-builder/metadata-builder.js';
import { findParamProblems } from '../metadata-builder/param-checks.js';
import { findResponseClassProblems } from '../metadata-builder/response-checks.js';
import { AuthorizationCheckerNotDefinedError } from '../error/authorization-checker-not-defined-error.js';
import { ParamConfigurationError } from '../error/param-configuration-error.js';
import { UnsupportedMediaTypeError } from '../http-error/unsupported-media-type-error.js';
import type { ActionMetadata } from '../metadata/action-metadata.js';
import type { ControllerMetadata } from '../metadata/controller-metadata.js';
import type { InterceptorMetadata } from '../metadata/interceptor-metadata.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import type { RoutingControllersOptions } from '../interfaces/routing-controllers-options.interface.js';
import { nameOfAction } from '../utils/class-name.util.js';
import { checkActionRoute } from '../utils/route.util.js';
import { isClass, missingMethodError } from '../utils/method-class.util.js';
import { responseTransformOf } from './response-transform.js';

/**
 * An interceptor as the actions call it: the result of the action, or of the interceptor before, goes in; what it
 * returns, or resolves to, goes on.
 */
type InterceptorFunction = (action: Action, result: unknown) => unknown;

/**
 * Registers controllers and middlewares in the given server framework.
 */
export class RoutingControllers<T extends BaseDriver> {
  // -------------------------------------------------------------------------
  // Private properties
  // -------------------------------------------------------------------------

  /**
   * Driver of the framework the controllers are registered in.
   */
  private driver: T;

  /**
   * Options given to the server factory.
   */
  private options: RoutingControllersOptions;

  /**
   * Used to check and handle controller action parameters.
   */
  private parameterHandler: ActionParameterHandler<T>;

  /**
   * Used to build metadata objects for controllers and middlewares.
   */
  private metadataBuilder: MetadataBuilder;

  /**
   * Global interceptors run on each controller action.
   */
  private interceptors: InterceptorMetadata[] = [];

  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  constructor(driver: T, options: RoutingControllersOptions) {
    this.driver = driver;
    this.options = options;
    this.parameterHandler = new ActionParameterHandler(driver);
    this.metadataBuilder = new MetadataBuilder(options);
  }

  // -------------------------------------------------------------------------
  // Public Methods
  // -------------------------------------------------------------------------

  /**
   * Initializes the things driver needs before routes and middleware registration.
   */
  initialize(): this {
    this.driver.initialize();
    return this;
  }

  /**
   * Registers the given interceptors as global ones, in the order of the list.
   */
  registerInterceptors(classes: readonly AnyClass[]): this {
    this.interceptors.push(...this.metadataBuilder.buildInterceptorMetadata(classes));
    return this;
  }

  /**
   * Registers the given controllers and their actions, in the order of the list.
   */
  registerControllers(classes: readonly AnyClass[]): this {
    const controllers = this.metadataBuilder.buildControllerMetadata(classes);
    this.checkControllers(controllers);
    this.driver.unansweredErrorFormat = unansweredErrorFormat(controllers);
    for (const controller of controllers) {
      for (const actionMetadata of controller.actions) {
        const interceptorFns = this.prepareInterceptors([
          ...this.interceptors,
          ...actionMetadata.controllerMetadata.interceptors,
          ...actionMetadata.interceptors,
        ]);
        this.driver.registerAction(actionMetadata, (action: Action) => {
          return this.executeAction(actionMetadata, action, interceptorFns);
        });
      }
    }
    this.driver.registerRoutes();
    return this;
  }

  /**
   * Registers the given global middlewares of one type, by descending priority, then in the order of the list.
   */
  registerMiddlewares(type: 'before' | 'after', classes: readonly AnyClass[]): this {
    const middlewares = this.metadataBuilder
      .buildMiddlewareMetadata(classes)
      .filter(middleware => middleware.global && middleware.type === type)
      .sort((middleware1, middleware2) => middleware2.priority - middleware1.priority);
    for (const middleware of middlewares) this.driver.registerMiddleware(middleware, this.options);

    return this;
  }

  /**
   * Registers what the driver runs after everything else, such as its default error handler.
   */
  registerErrorHandler(): this {
    this.driver.registerErrorHandler();
    return this;
  }

  // -------------------------------------------------------------------------
  // Protected Methods
  // -------------------------------------------------------------------------

  /**
   * Executes given controller action. Every failure, synchronous or not, from reading a parameter to an
   * interceptor, goes to the driver's error handling once; the returned promise rejects only when the driver's
   * handling rethrows, which the koa driver does when the default error handler is off.
   */
  protected async executeAction(
    actionMetadata: ActionMetadata,
    action: Action,
    interceptorFns: InterceptorFunction[],
  ): Promise<unknown> {
    let params: unknown[];
    try {
      if (refusesUnreadBody(actionMetadata) && this.driver.isBodyUnread(action)) {
        throw new UnsupportedMediaTypeError('The media type of the request body is not supported.');
      }
      params = await this.handleParams(actionMetadata, action);
    } catch (error) {
      // Reading the parameters checks the request: the currentUserChecker and the parameter decorators run here.
      return this.driver.handleError(this.driver.markRequestError(error), actionMetadata, action);
    }
    let result: unknown;
    try {
      result = await actionMetadata.callMethod(params, action);
      for (const interceptorFn of interceptorFns) result = await interceptorFn(action, result);
    } catch (error) {
      // An interceptor failed: nothing else will read the stream or the cursor that the action opened.
      this.driver.endResult(result, action);
      return this.driver.handleError(error, actionMetadata, action);
    }
    try {
      return await this.driver.handleSuccess(result, actionMetadata, action);
    } catch (error) {
      return this.driver.handleError(error, actionMetadata, action);
    }
  }

  /**
   * The values of the parameters of an action, in the order of the parameters, which the metadata builder sorted by
   * their index. The current user comes first: an anonymous request to an action that requires one is answered with
   * its 401 before the other parameters are read and validated, so that their errors never tell such a client what the
   * action expects, whatever the order of the parameters and however long the currentUserChecker takes.
   */
  protected async handleParams(actionMetadata: ActionMetadata, action: Action): Promise<unknown[]> {
    const isUser = (param: ParamMetadata): boolean => param.type === 'current-user';
    const users = await Promise.all(
      actionMetadata.params.filter(isUser).map(param => this.parameterHandler.handle(action, param)),
    );
    return Promise.all(
      actionMetadata.params.map(param => (isUser(param) ? users.shift() : this.parameterHandler.handle(action, param))),
    );
  }

  /**
   * Creates the functions that run the given interceptors of an action, in the order they run: by descending priority,
   * and those of one priority in the order given.
   */
  protected prepareInterceptors(uses: InterceptorMetadata[]): InterceptorFunction[] {
    const ordered = uses.toSorted((use1, use2) => use2.priority - use1.priority);
    return ordered.map(use => {
      if ((use.interceptor.prototype as Partial<InterceptorInterface> | undefined)?.intercept) {
        return (action: Action, result: unknown) =>
          getFromContainer(use.interceptor as ClassConstructor<InterceptorInterface>, action).intercept(action, result);
      }
      if (isClass(use.interceptor)) throw missingMethodError('interceptor', use.interceptor, 'intercept() method');
      return use.interceptor;
    });
  }

  // -------------------------------------------------------------------------
  // Private Methods
  // -------------------------------------------------------------------------

  /**
   * Checks every action before any route exists, so that a misconfigured one stops the server at startup instead of
   * failing on each request.
   */
  private checkControllers(controllers: readonly ControllerMetadata[]): void {
    if (
      this.driver.authorizationChecker === undefined &&
      controllers.some(controller => controller.actions.some(action => action.isAuthorizedUsed))
    ) {
      throw new AuthorizationCheckerNotDefinedError();
    }
    const problems = findParamProblems(controllers, {
      hasCurrentUserChecker: this.driver.currentUserChecker !== undefined,
      findDriverProblem: param => this.driver.findParamProblem(param),
    });
    if (problems.length > 0) throw new ParamConfigurationError(problems);
    if (this.driver.responseValidation !== false) {
      const responseProblems = findResponseClassProblems(controllers, this.driver.responseValidation, action =>
        responseTransformOf(action, this.driver),
      );
      if (responseProblems.length > 0) {
        throw new TypeError(
          ['The responseValidation option would refuse every response of these actions:', ...responseProblems].join(
            '\n',
          ),
        );
      }
    }
    checkRoutes(controllers, this.driver.routePrefix);
  }
}

/**
 * Whether an action refuses a body that its parser left unread, for its media type. A JSON action takes JSON: a form is
 * no missing body. An action that reads the bytes next to the parsed body would find none of either. The others take
 * such a body for none.
 */
function refusesUnreadBody(action: ActionMetadata): boolean {
  return action.isBodyParsed && (action.isJsonAction || action.isRawBodyUsed);
}

/**
 * The format of the errors that no action answers, by the actions of the server: JSON when they are all JSON actions,
 * as on a server of `@JsonController()` classes only, or when there is none; text when none is; negotiated with the
 * Accept header of each request when some are.
 */
function unansweredErrorFormat(controllers: readonly ControllerMetadata[]): BaseDriver['unansweredErrorFormat'] {
  const actions = controllers.flatMap(controller => controller.actions);
  const jsonActions = actions.filter(action => action.isJsonAction).length;
  if (jsonActions === actions.length) return 'json';
  return jsonActions === 0 ? 'text' : 'negotiated';
}

/**
 * Stops each route that would not answer the path its decorators spell, for lack of a slash, as `checkActionRoute`
 * tells.
 */
function checkRoutes(controllers: readonly ControllerMetadata[], routePrefix: string): void {
  for (const controller of controllers) {
    for (const action of controller.actions) {
      checkActionRoute(routePrefix, controller.route, action.route, nameOfAction(action));
    }
  }
}
