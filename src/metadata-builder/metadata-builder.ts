import { ActionMetadata } from '../metadata/action-metadata.js';
import { ControllerMetadata } from '../metadata/controller-metadata.js';
import { InterceptorMetadata } from '../metadata/interceptor-metadata.js';
import { MiddlewareMetadata } from '../metadata/middleware-metadata.js';
import { ParamMetadata } from '../metadata/param-metadata.js';
import { ResponseHandlerMetadata } from '../metadata/response-handler-metadata.js';
import type { RoutingControllersOptions } from '../interfaces/routing-controllers-options.interface.js';
import type { ResponseHandlerMetadataArgs } from '../interfaces/metadata-args/response-handler-metadata-args.interface.js';
import type { OpenApiMetadataArgs } from '../interfaces/metadata-args/open-api-metadata-args.interface.js';
import { UseMetadata } from '../metadata/use-metadata.js';
import { getMetadataArgsStorage } from './metadata-args-storage.js';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import { nameOf } from '../utils/class-name.util.js';
import { prefixedBaseRoute } from '../utils/route.util.js';

/**
 * Builds metadata from the given metadata arguments.
 *
 * A controller inherits the actions of its ancestors. For an inherited action, each kind of metadata comes from the
 * nearest class that declares it, from the controller down to the class that declares the route: the parameters, each
 * kind of response handler (each header by its name), the `@UseBefore` middlewares, the `@UseAfter` middlewares and
 * the interceptors, and the `@OpenAPI()` and `@ResponseSchema()` entries of the openapi entry. A subclass that declares
 * the route again starts a new action. The decorators on the classes follow the same rule along the whole chain of
 * ancestors, but for `@RoutePrefix()`, whose prefixes add up.
 */
export class MetadataBuilder {
  private options: RoutingControllersOptions;

  constructor(options: RoutingControllersOptions) {
    this.options = options;
  }

  // -------------------------------------------------------------------------
  // Public Methods
  // -------------------------------------------------------------------------

  /**
   * Builds the metadata of the given controllers, in the order of the list. A class that is no controller throws a
   * `TypeError`, as in the two lists below: what the application expects of it would be missing without a sign.
   */
  buildControllerMetadata(classes: readonly AnyClass[]): ControllerMetadata[] {
    return this.createControllers(classes);
  }

  /**
   * Builds the metadata of the given global middlewares, in the order of the list.
   */
  buildMiddlewareMetadata(classes: readonly AnyClass[]): MiddlewareMetadata[] {
    return this.createMiddlewares(classes);
  }

  /**
   * Builds the metadata of the given global interceptors, in the order of the list.
   */
  buildInterceptorMetadata(classes: readonly AnyClass[]): InterceptorMetadata[] {
    return this.createInterceptors(classes);
  }

  // -------------------------------------------------------------------------
  // Protected Methods
  // -------------------------------------------------------------------------

  /**
   * Creates middleware metadatas.
   */
  protected createMiddlewares(classes: readonly AnyClass[]): MiddlewareMetadata[] {
    const middlewares = getMetadataArgsStorage().filterMiddlewareMetadatasForClasses(classes);
    this.checkListed('middlewares', classes, middlewares, '@Middleware()');
    return middlewares.map(middlewareArgs => new MiddlewareMetadata(middlewareArgs));
  }

  /**
   * Creates interceptor metadatas.
   */
  protected createInterceptors(classes: readonly AnyClass[]): InterceptorMetadata[] {
    const interceptors = getMetadataArgsStorage().filterInterceptorMetadatasForClasses(classes);
    this.checkListed('interceptors', classes, interceptors, '@Interceptor()');
    return interceptors.map(
      interceptorArgs =>
        new InterceptorMetadata({
          ...interceptorArgs,
          interceptor: interceptorArgs.target,
        }),
    );
  }

  /**
   * Creates controller metadatas.
   */
  protected createControllers(classes: readonly AnyClass[]): ControllerMetadata[] {
    const controllers = getMetadataArgsStorage().filterControllerMetadatasForClasses(classes);
    this.checkListed('controllers', classes, controllers, '@Controller() or @JsonController()');
    return controllers.map(controllerArgs => {
      const { target, route } = controllerArgs;
      const ancestry = this.getAncestry(target);
      const prefixes = ancestry
        .toReversed()
        .flatMap(cls => getMetadataArgsStorage().filterRoutePrefixesWithTarget(cls));
      const controller = new ControllerMetadata({
        ...controllerArgs,
        route: prefixedBaseRoute(prefixes, route, target),
      });
      controller.build(this.createResponseHandlers(ancestry, undefined));
      controller.actions = this.createActions(controller, ancestry);
      controller.uses = this.createUses(ancestry, undefined);
      controller.interceptors = this.createInterceptorUses(ancestry, undefined);
      controller.openApis = this.createOpenApis(ancestry, undefined);
      return controller;
    });
  }

  /**
   * Creates action metadatas: those of the controller, then those of its ancestors that the controller does not
   * declare again.
   */
  protected createActions(controller: ControllerMetadata, ancestry: AnyClass[]): ActionMetadata[] {
    const actionsWithTarget: ActionMetadata[] = [];
    ancestry.forEach((declaringClass, depth) => {
      // The methods found in nearer classes, read before this class's own: one class may give a method two routes.
      const methods = actionsWithTarget.map(action => action.method);
      getMetadataArgsStorage()
        .filterActionsWithTarget(declaringClass)
        .filter(({ method }) => !methods.includes(method))
        .forEach(actionArgs => {
          // The action belongs to the controller, which creates the instance; its metadata comes from the classes
          // between the controller and the class that declares the route.
          const classes = ancestry.slice(0, depth + 1);
          const options = { ...controller.options, ...actionArgs.options };
          const action = new ActionMetadata(
            controller,
            { ...actionArgs, target: controller.target, options },
            this.options,
          );
          action.params = this.createParams(action, classes);
          action.uses = this.createUses(classes, action.method);
          action.interceptors = this.createInterceptorUses(classes, action.method);
          action.openApis = this.createOpenApis(classes, action.method);
          action.build(this.createResponseHandlers(classes, action.method));

          actionsWithTarget.push(action);
        });
    });

    return actionsWithTarget;
  }

  /**
   * Creates param metadatas, from the nearest class that decorates parameters of the method, sorted by their index.
   */
  protected createParams(action: ActionMetadata, classes: AnyClass[]): ParamMetadata[] {
    return this.nearest(classes, cls => getMetadataArgsStorage().filterParamsWithTargetAndMethod(cls, action.method))
      .map(paramArgs => new ParamMetadata(action, paramArgs, this.options))
      .sort((param1, param2) => param1.index - param2.index);
  }

  /**
   * Creates the response handlers of an action, or with no method of a controller: each kind from the nearest class
   * that has it. Within a class they keep the order of the decorators.
   */
  protected createResponseHandlers(classes: AnyClass[], method: string | undefined): ResponseHandlerMetadata[] {
    const kindOf = (handler: ResponseHandlerMetadataArgs): string =>
      handler.type === 'header' ? `header:${String(handler.value).toLowerCase()}` : handler.type;
    const found = new Set<string>();
    const handlers: ResponseHandlerMetadataArgs[] = [];
    for (const cls of classes) {
      const own = getMetadataArgsStorage()
        .filterResponseHandlersWithTarget(cls)
        .filter(handler => handler.method === method);
      handlers.push(...own.filter(handler => !found.has(kindOf(handler))));
      for (const handler of own) found.add(kindOf(handler));
    }
    return handlers.map(handlerArgs => new ResponseHandlerMetadata(handlerArgs));
  }

  /**
   * Creates the middlewares used by an action, or with no method by a controller: those that run before it and those
   * that run after it, each list from the nearest class that has one.
   */
  protected createUses(classes: AnyClass[], method: string | undefined): UseMetadata[] {
    const uses = (afterAction: boolean): UseMetadata[] =>
      this.nearest(classes, cls =>
        getMetadataArgsStorage()
          .filterUsesWithTargetAndMethod(cls, method)
          .filter(use => use.afterAction === afterAction),
      ).map(useArgs => new UseMetadata(useArgs));
    // The storage order of the before and after middlewares is kept apart, which is all the drivers read.
    return [...uses(false), ...uses(true)];
  }

  /**
   * Creates the interceptors used by an action, or with no method by a controller, from the nearest class that has
   * them. One without a priority of its own has that of the `@Interceptor()` of its class, if any.
   */
  protected createInterceptorUses(classes: AnyClass[], method: string | undefined): InterceptorMetadata[] {
    const storage = getMetadataArgsStorage();
    return this.nearest(classes, cls => storage.filterInterceptorUsesWithTargetAndMethod(cls, method)).map(useArgs => {
      const declared = storage.interceptors.find(({ target }) => target === useArgs.interceptor);
      return new InterceptorMetadata({ ...useArgs, priority: useArgs.priority ?? declared?.priority });
    });
  }

  /**
   * Creates the `@OpenAPI()` and `@ResponseSchema()` entries of an action, or with no method of a controller: the
   * `@ResponseSchema()` entries, then the `@OpenAPI()` ones, each kind from the nearest class that has it, in the
   * order the decorators are written.
   */
  protected createOpenApis(classes: AnyClass[], method: string | undefined): OpenApiMetadataArgs[] {
    const ofType = (type: OpenApiMetadataArgs['type']): OpenApiMetadataArgs[] =>
      this.nearest(classes, cls =>
        getMetadataArgsStorage()
          .filterOpenApisWithTargetAndMethod(cls, method)
          .filter(entry => entry.type === type)
          // The decorators of one member run from the bottom up: reversed, the entries follow the written order.
          .reverse(),
      );
    return [...ofType('response-schema'), ...ofType('open-api')];
  }

  // -------------------------------------------------------------------------
  // Private Methods
  // -------------------------------------------------------------------------

  /**
   * Throws a `TypeError` that names every class of a list without the decorator of that list.
   *
   * @param option - The option that gives the list.
   * @param classes - The classes of the list.
   * @param found - The metadata that the decorators of the list declared for them.
   * @param decorators - The decorators of the list, as the message names them.
   */
  private checkListed(
    option: 'controllers' | 'middlewares' | 'interceptors',
    classes: readonly AnyClass[],
    found: readonly { target: AnyClass }[],
    decorators: string,
  ): void {
    const declared = new Set(found.map(({ target }) => target));
    const others = classes.filter(cls => !declared.has(cls));
    if (others.length === 0) return;
    throw new TypeError(
      `The ${option} option lists classes that are no ${option}: ${others.map(nameOf).join(', ')}. Each class of the ` +
        `list needs ${decorators} itself: leave out a class without it, such as a service or a base class. If a ` +
        'class has it, another major version of @kken94/routing-controllers decorated it, whose metadata this one ' +
        'does not read.',
    );
  }

  /**
   * The class and its ancestors, nearest first.
   */
  private getAncestry(target: AnyClass): AnyClass[] {
    const ancestry: AnyClass[] = [];
    for (
      let cls: unknown = target;
      typeof cls === 'function' && cls !== Function.prototype;
      cls = Object.getPrototypeOf(cls)
    ) {
      // Each prototype of a class up to Function.prototype is a class: the one it extends.
      ancestry.push(cls as AnyClass);
    }
    return ancestry;
  }

  /**
   * The entries of the nearest class that has entries: those of a subclass replace those of its ancestors.
   */
  private nearest<T>(classes: AnyClass[], entriesOf: (cls: AnyClass) => T[]): T[] {
    for (const cls of classes) {
      const entries = entriesOf(cls);
      if (entries.length > 0) return entries;
    }
    return [];
  }
}
