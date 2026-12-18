import { CustomParameterDecorator } from './interfaces/custom-parameter-decorator.interface';
import { BaseDriver } from './driver/base-driver';
import { ExpressDriver } from './express/express-driver';
import { KoaDriver } from './koa/koa-driver';
import { MetadataArgsStorage } from './metadata-builder/metadata-args-storage';
import { RoutingControllers } from './driver/routing-controllers';
import { RoutingControllersOptions } from './interfaces/routing-controllers-options.interface';
import { ValidationOptions } from 'class-validator';
import { importClassesFromDirectories } from './util/importClassesFromDirectories';

// -------------------------------------------------------------------------
// Main exports
// -------------------------------------------------------------------------

export * from './container/container';

export * from './decorators/all.decorator';
export * from './decorators/authorized.decorator';
export * from './decorators/body.decorator';
export * from './decorators/body-param.decorator';
export * from './decorators/content-type.decorator';
export * from './decorators/controller.decorator';
export * from './decorators/cookie-param.decorator';
export * from './decorators/cookie-params.decorator';
export * from './decorators/ctx.decorator';
export * from './decorators/current-user.decorator';
export * from './decorators/delete.decorator';
export * from './decorators/get.decorator';
export * from './decorators/head.decorator';
export * from './decorators/header.decorator';
export * from './decorators/header-param.decorator';
export * from './decorators/header-params.decorator';
export * from './decorators/http-code.decorator';
export * from './decorators/interceptor.decorator';
export * from './decorators/json-controller.decorator';
export * from './decorators/location.decorator';
export * from './decorators/method.decorator';
export * from './decorators/middleware.decorator';
export * from './decorators/on-null.decorator';
export * from './decorators/on-undefined.decorator';
export * from './decorators/param.decorator';
export * from './decorators/params.decorator';
export * from './decorators/patch.decorator';
export * from './decorators/post.decorator';
export * from './decorators/put.decorator';
export * from './decorators/query-param.decorator';
export * from './decorators/query-params.decorator';
export * from './decorators/redirect.decorator';
export * from './decorators/render.decorator';
export * from './decorators/req.decorator';
export * from './decorators/res.decorator';
export * from './decorators/response-class-transform-options.decorator';
export * from './decorators/session.decorator';
export * from './decorators/session-param.decorator';
export * from './decorators/state.decorator';
export * from './decorators/uploaded-file.decorator';
export * from './decorators/uploaded-files.decorator';
export * from './decorators/use-after.decorator';
export * from './decorators/use-before.decorator';
export * from './decorators/use-interceptor.decorator';

export * from './interfaces/decorator-options/body-options.interface';
export * from './interfaces/decorator-options/param-options.interface';
export * from './interfaces/decorator-options/upload-options.interface';

export * from './http-error/http-error';
export * from './http-error/internal-server-error';
export * from './http-error/bad-request-error';
export * from './http-error/forbidden-error';
export * from './http-error/not-acceptable-error';
export * from './http-error/method-not-allowed-error';
export * from './http-error/not-found-error';
export * from './http-error/unauthorized-error';
export * from './http-error/unprocessable-entity-error';

export * from './express/interfaces/express-middleware.interface';
export * from './express/interfaces/express-error-middleware.interface';
export * from './koa/interfaces/koa-middleware.interface';
export * from './metadata-builder/metadata-args-storage';
export * from './metadata/action-metadata';
export * from './metadata/controller-metadata';
export * from './metadata/interceptor-metadata';
export * from './metadata/middleware-metadata';
export * from './metadata/param-metadata';
export * from './metadata/response-handler-metadata';
export * from './metadata/use-metadata';

export * from './interfaces/routing-controllers-options.interface';
export * from './interfaces/custom-parameter-decorator.interface';
export * from './interfaces/role-checker.interface';
export * from './interfaces/action.interface';
export * from './interfaces/interceptor.interface';
export * from './interfaces/current-user-checker.type';
export * from './interfaces/authorization-checker.type';

export * from './driver/base-driver';
export * from './express/express-driver';
export * from './koa/koa-driver';

// -------------------------------------------------------------------------
// Main Functions
// -------------------------------------------------------------------------

/**
 * Gets metadata args storage.
 * Metadata args storage follows the best practices and stores metadata in a global variable.
 */
export function getMetadataArgsStorage(): MetadataArgsStorage {
  if (!(global as any).routingControllersMetadataArgsStorage)
    (global as any).routingControllersMetadataArgsStorage = new MetadataArgsStorage();

  return (global as any).routingControllersMetadataArgsStorage;
}

/**
 * Registers all loaded actions in your express application.
 */
export function useExpressServer<T>(expressServer: T, options?: RoutingControllersOptions): T {
  const driver = new ExpressDriver(expressServer);
  return createServer(driver, options);
}

/**
 * Registers all loaded actions in your express application.
 */
export function createExpressServer(options?: RoutingControllersOptions): any {
  const driver = new ExpressDriver();
  return createServer(driver, options);
}

/**
 * Registers all loaded actions in your koa application.
 */
export function useKoaServer<T>(koaApp: T, options?: RoutingControllersOptions): T {
  const driver = new KoaDriver(koaApp);
  return createServer(driver, options);
}

/**
 * Registers all loaded actions in your koa application.
 */
export function createKoaServer(options?: RoutingControllersOptions): any {
  const driver = new KoaDriver();
  return createServer(driver, options);
}

/**
 * Registers all loaded actions in your application using selected driver.
 */
export function createServer<T extends BaseDriver>(driver: T, options?: RoutingControllersOptions): any {
  createExecutor(driver, options);
  return driver.app;
}

/**
 * Registers all loaded actions in your express application.
 */
export function createExecutor<T extends BaseDriver>(driver: T, options: RoutingControllersOptions = {}): void {
  // import all controllers and middlewares and error handlers (new way)
  let controllerClasses: Function[];
  if (options && options.controllers && options.controllers.length) {
    controllerClasses = (options.controllers as any[]).filter(controller => controller instanceof Function);
    const controllerDirs = (options.controllers as any[]).filter(controller => typeof controller === 'string');
    controllerClasses.push(...importClassesFromDirectories(controllerDirs));
  }
  let middlewareClasses: Function[];
  if (options && options.middlewares && options.middlewares.length) {
    middlewareClasses = (options.middlewares as any[]).filter(controller => controller instanceof Function);
    const middlewareDirs = (options.middlewares as any[]).filter(controller => typeof controller === 'string');
    middlewareClasses.push(...importClassesFromDirectories(middlewareDirs));
  }
  let interceptorClasses: Function[];
  if (options && options.interceptors && options.interceptors.length) {
    interceptorClasses = (options.interceptors as any[]).filter(controller => controller instanceof Function);
    const interceptorDirs = (options.interceptors as any[]).filter(controller => typeof controller === 'string');
    interceptorClasses.push(...importClassesFromDirectories(interceptorDirs));
  }

  if (options && options.development !== undefined) {
    driver.developmentMode = options.development;
  } else {
    driver.developmentMode = process.env.NODE_ENV !== 'production';
  }

  if (options.defaultErrorHandler !== undefined) {
    driver.isDefaultErrorHandlingEnabled = options.defaultErrorHandler;
  } else {
    driver.isDefaultErrorHandlingEnabled = true;
  }

  if (options.classTransformer !== undefined) {
    driver.useClassTransformer = options.classTransformer;
  } else {
    driver.useClassTransformer = true;
  }

  if (options.validation !== undefined) {
    driver.enableValidation = !!options.validation;
    if (options.validation instanceof Object) driver.validationOptions = options.validation as ValidationOptions;
  } else {
    driver.enableValidation = true;
  }

  driver.classToPlainTransformOptions = options.classToPlainTransformOptions;
  driver.plainToClassTransformOptions = options.plainToClassTransformOptions;

  if (options.errorOverridingMap !== undefined) driver.errorOverridingMap = options.errorOverridingMap;

  if (options.routePrefix !== undefined) driver.routePrefix = options.routePrefix;

  if (options.currentUserChecker !== undefined) driver.currentUserChecker = options.currentUserChecker;

  if (options.authorizationChecker !== undefined) driver.authorizationChecker = options.authorizationChecker;

  driver.cors = options.cors;

  // next create a controller executor
  new RoutingControllers(driver, options)
    .initialize()
    .registerInterceptors(interceptorClasses)
    .registerMiddlewares('before', middlewareClasses)
    .registerControllers(controllerClasses)
    .registerMiddlewares('after', middlewareClasses); // todo: register only for loaded controllers?
}

/**
 * Registers custom parameter decorator used in the controller actions.
 */
export function createParamDecorator(options: CustomParameterDecorator) {
  return function (object: Object, method: string, index: number) {
    getMetadataArgsStorage().params.push({
      type: 'custom-converter',
      object: object,
      method: method,
      index: index,
      parse: false,
      required: options.required,
      transform: options.value,
    });
  };
}
