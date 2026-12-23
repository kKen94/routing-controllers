import type { ControllerMetadataArgs } from '../interfaces/metadata-args/controller-metadata-args.interface.js';
import type { ActionMetadataArgs } from '../interfaces/metadata-args/action-metadata-args.interface.js';
import type { ParamMetadataArgs } from '../interfaces/metadata-args/param-metadata-args.interface.js';
import type { ResponseHandlerMetadataArgs } from '../interfaces/metadata-args/response-handler-metadata-args.interface.js';
import type { MiddlewareMetadataArgs } from '../interfaces/metadata-args/middleware-metadata-args.interface.js';
import type { UseMetadataArgs } from '../interfaces/metadata-args/use-metadata-args.interface.js';
import type { UseInterceptorMetadataArgs } from '../interfaces/metadata-args/use-interceptor-metadata-args.interface.js';
import type { InterceptorMetadataArgs } from '../interfaces/metadata-args/interceptor-metadata-args.interface.js';
import type { OpenApiMetadataArgs } from '../interfaces/metadata-args/open-api-metadata-args.interface.js';
import type { RoutePrefixMetadataArgs } from '../interfaces/metadata-args/route-prefix-metadata-args.interface.js';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import { getSharedMetadataArgs } from './shared-metadata-args.js';

/**
 * The metadata of the decorators. Every copy of this major version loaded in one process, such as its ESM and its
 * CommonJS build, keeps it in the same plain data on the global object, and reads and changes it through a storage of
 * its own, the one `getMetadataArgsStorage()` returns: each array below is the array of the shared data, read at each
 * access, which the decorators push to. Any instance of the class is a view of the same data.
 */
export class MetadataArgsStorage {
  // -------------------------------------------------------------------------
  // Properties
  // -------------------------------------------------------------------------

  /**
   * Registered controller metadata args.
   */
  get controllers(): ControllerMetadataArgs[] {
    return getSharedMetadataArgs().controllers;
  }

  /**
   * Registered `@RoutePrefix()` metadata args.
   */
  get routePrefixes(): RoutePrefixMetadataArgs[] {
    return getSharedMetadataArgs().routePrefixes;
  }

  /**
   * Registered middleware metadata args.
   */
  get middlewares(): MiddlewareMetadataArgs[] {
    return getSharedMetadataArgs().middlewares;
  }

  /**
   * Registered interceptor metadata args.
   */
  get interceptors(): InterceptorMetadataArgs[] {
    return getSharedMetadataArgs().interceptors;
  }

  /**
   * Registered "use middleware" metadata args.
   */
  get uses(): UseMetadataArgs[] {
    return getSharedMetadataArgs().uses;
  }

  /**
   * Registered "use interceptor" metadata args.
   */
  get useInterceptors(): UseInterceptorMetadataArgs[] {
    return getSharedMetadataArgs().useInterceptors;
  }

  /**
   * Registered action metadata args.
   */
  get actions(): ActionMetadataArgs[] {
    return getSharedMetadataArgs().actions;
  }

  /**
   * Registered param metadata args.
   */
  get params(): ParamMetadataArgs[] {
    return getSharedMetadataArgs().params;
  }

  /**
   * Registered response handler metadata args.
   */
  get responseHandlers(): ResponseHandlerMetadataArgs[] {
    return getSharedMetadataArgs().responseHandlers;
  }

  /**
   * Registered `@OpenAPI()` and `@ResponseSchema()` metadata args, in the order the decorators ran.
   */
  get openApis(): OpenApiMetadataArgs[] {
    return getSharedMetadataArgs().openApis;
  }

  // -------------------------------------------------------------------------
  // Public Methods
  // -------------------------------------------------------------------------

  /**
   * The global middlewares of the given classes, in the order of the list.
   */
  filterMiddlewareMetadatasForClasses(classes: readonly AnyClass[]): MiddlewareMetadataArgs[] {
    return classes.flatMap(cls => this.middlewares.filter(middleware => middleware.target === cls));
  }

  /**
   * The global interceptors of the given classes, in the order of the list.
   */
  filterInterceptorMetadatasForClasses(classes: readonly AnyClass[]): InterceptorMetadataArgs[] {
    return classes.flatMap(cls => this.interceptors.filter(interceptor => interceptor.target === cls));
  }

  /**
   * The controllers of the given classes, in the order of the list, which is the order their routes are registered
   * in.
   */
  filterControllerMetadatasForClasses(classes: readonly AnyClass[]): ControllerMetadataArgs[] {
    return classes.flatMap(cls => this.controllers.filter(controller => controller.target === cls));
  }

  /**
   * The `@RoutePrefix()` entries of a class itself, not those of its ancestors: one at most from the decorator, which
   * a class takes once.
   */
  filterRoutePrefixesWithTarget(target: AnyClass): RoutePrefixMetadataArgs[] {
    return this.routePrefixes.filter(entry => entry.target === target);
  }

  /**
   * Filters registered actions by a given classes.
   */
  filterActionsWithTarget(target: AnyClass): ActionMetadataArgs[] {
    return this.actions.filter(action => action.target === target);
  }

  /**
   * Filters registered "use middlewares" by a given target class and method name.
   */
  filterUsesWithTargetAndMethod(target: AnyClass, methodName: string | undefined): UseMetadataArgs[] {
    return this.uses.filter(use => {
      return use.target === target && use.method === methodName;
    });
  }

  /**
   * Filters registered "use interceptors" by a given target class and method name.
   */
  filterInterceptorUsesWithTargetAndMethod(
    target: AnyClass,
    methodName: string | undefined,
  ): UseInterceptorMetadataArgs[] {
    return this.useInterceptors.filter(use => {
      return use.target === target && use.method === methodName;
    });
  }

  /**
   * Filters parameters by a given classes.
   */
  filterParamsWithTargetAndMethod(target: AnyClass, methodName: string): ParamMetadataArgs[] {
    return this.params.filter(param => {
      return param.object === target.prototype && param.method === methodName;
    });
  }

  /**
   * Filters response handlers by a given class.
   */
  filterResponseHandlersWithTarget(target: AnyClass): ResponseHandlerMetadataArgs[] {
    return this.responseHandlers.filter(property => {
      return property.target === target;
    });
  }

  /**
   * Filters response handlers by a given classes.
   */
  filterResponseHandlersWithTargetAndMethod(target: AnyClass, methodName: string): ResponseHandlerMetadataArgs[] {
    return this.responseHandlers.filter(property => {
      return property.target === target && property.method === methodName;
    });
  }

  /**
   * The `@OpenAPI()` and `@ResponseSchema()` entries of a class, or of one of its methods, in the order the decorators
   * ran: from the bottom up for the decorators of one member.
   */
  filterOpenApisWithTargetAndMethod(target: AnyClass, methodName: string | undefined): OpenApiMetadataArgs[] {
    return this.openApis.filter(entry => entry.target === target && entry.method === methodName);
  }

  /**
   * Removes all saved metadata, that of every copy of this major version: the arrays are emptied in place, so that
   * every copy sees them empty.
   */
  reset(): void {
    const data = getSharedMetadataArgs();
    const lists = [
      data.controllers,
      data.routePrefixes,
      data.middlewares,
      data.interceptors,
      data.uses,
      data.useInterceptors,
      data.actions,
      data.params,
      data.responseHandlers,
      data.openApis,
    ];
    for (const list of lists) list.length = 0;
  }
}

/** The storage of this copy. */
const storage = new MetadataArgsStorage();

/**
 * The storage of the metadata of the decorators, through which this copy reads and changes the metadata that every
 * copy of this major version shares. Each copy has its own, over the same data.
 */
export function getMetadataArgsStorage(): MetadataArgsStorage {
  return storage;
}
