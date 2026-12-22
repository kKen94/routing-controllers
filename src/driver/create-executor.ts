import type { ValidatorOptions } from '@kken94/class-validator';
import type { RoutingControllersOptions } from '../interfaces/routing-controllers-options.interface.js';
import { classList } from '../utils/class-list.util.js';
import { checkedErrorFormatter } from '../utils/error-formatter.util.js';
import { isHeaderValue } from '../utils/error-headers.util.js';
import { normalizeRoutePrefix } from '../utils/route.util.js';
import type { BaseDriver } from './base-driver.js';
import { RoutingControllers } from './routing-controllers.js';

/**
 * Registers the controllers, middlewares and interceptors of the options with the given driver, and returns the
 * driver's application.
 */
export function createServer<T extends BaseDriver>(driver: T, options?: RoutingControllersOptions): T['app'] {
  createExecutor(driver, options);
  return driver.app;
}

/**
 * Registers the controllers, middlewares and interceptors of the options with the given driver. Only the listed
 * classes count: an omitted or empty list registers none, and decorating a class never registers it by itself.
 * Controllers are registered in the order of their list. The `cors`, `multer` and `bodyParser` options of a server go
 * to the constructor of the driver.
 */
export function createExecutor(driver: BaseDriver, options: RoutingControllersOptions = {}): void {
  checkRemovedOptions(options);
  checkDriverOptions(driver, options);
  const controllerClasses = classList(options.controllers, 'controllers');
  const middlewareClasses = classList(options.middlewares, 'middlewares');
  const interceptorClasses = classList(options.interceptors, 'interceptors');

  setErrorOptions(driver, options);

  if (options.classTransformer !== undefined) {
    driver.useClassTransformer = options.classTransformer;
  } else {
    driver.useClassTransformer = true;
  }

  if (options.validation !== undefined) {
    driver.enableValidation = !!options.validation;
    if (typeof options.validation === 'object') driver.validationOptions = options.validation;
  } else {
    driver.enableValidation = true;
  }

  driver.responseValidation = responseValidationOf(options.responseValidation);

  driver.instanceToPlainOptions = options.instanceToPlainOptions;
  driver.plainToInstanceOptions = options.plainToInstanceOptions;

  // The prefix is normalized here once, and both drivers use it for the routes and the global middlewares alike.
  driver.routePrefix = normalizeRoutePrefix(options.routePrefix);

  if (options.currentUserChecker !== undefined) driver.currentUserChecker = options.currentUserChecker;

  if (options.authorizationChecker !== undefined) driver.authorizationChecker = options.authorizationChecker;

  new RoutingControllers(driver, options)
    .initialize()
    .registerInterceptors(interceptorClasses)
    .registerMiddlewares('before', middlewareClasses)
    .registerControllers(controllerClasses)
    .registerMiddlewares('after', middlewareClasses)
    .registerErrorHandler();
}

/**
 * Gives the driver the options of the error handling, checked: a JavaScript caller, or a cast, would otherwise find a
 * mistake only with the first error.
 */
function setErrorOptions(driver: BaseDriver, options: RoutingControllersOptions): void {
  // Only an explicit true: NODE_ENV is often unset in containers, and the details of errors must not reach clients
  // because of a missing variable.
  driver.developmentMode = options.development === true;
  driver.isDefaultErrorHandlingEnabled = true;
  if (options.defaultErrorHandler !== undefined) driver.isDefaultErrorHandlingEnabled = options.defaultErrorHandler;
  const errorFormatter = checkedErrorFormatter(options.errorFormatter);
  if (errorFormatter !== undefined) driver.errorFormatter = errorFormatter;
  if (options.onLateError !== undefined) {
    if (typeof options.onLateError !== 'function') throw new TypeError('The onLateError option must be a function.');
    driver.lateErrorHandler = options.onLateError;
  }
  if (options.authorizationChallenge !== undefined) {
    if (!isHeaderValue(options.authorizationChallenge)) {
      throw new TypeError(
        'The authorizationChallenge option takes the value of a WWW-Authenticate header, such as ' +
          '\'Bearer realm="api"\'.',
      );
    }
    driver.authorizationChallenge = options.authorizationChallenge;
  }
}

/**
 * The class-validator options of the responseValidation option, or false when the results are not validated. The
 * results are validated, never changed: `whitelist` alone would strip nothing from what goes out, while it looks as if
 * it did, so that it is a startup error.
 */
function responseValidationOf(option: unknown): false | ValidatorOptions {
  if (option === undefined || option === false) return false;
  if (option === true) return {};
  if (typeof option !== 'object' || option === null || Array.isArray(option)) {
    throw new TypeError('The responseValidation option takes true, false, or the options of @kken94/class-validator.');
  }
  const options = option as ValidatorOptions;
  if (options.whitelist === true && options.forbidNonWhitelisted !== true) {
    throw new TypeError(
      'The responseValidation option validates the results, it does not change them: `whitelist` alone strips ' +
        'nothing from what is sent. Add `forbidNonWhitelisted: true` to refuse the results with properties that ' +
        'the classes do not declare, or remove `whitelist`; to send only what the classes declare, use ' +
        '`@Exclude()` and `@Expose()` of class-transformer.',
    );
  }
  return options;
}

/**
 * The options of earlier versions that no longer exist, with their replacements. TypeScript rejects them, but a
 * JavaScript caller, or a cast, would otherwise lose them silently: a dropped `excludeExtraneousValues` would send
 * fields that the application meant to hide.
 */
const REMOVED_OPTIONS: Readonly<Record<string, string>> = {
  classToPlainTransformOptions: 'instanceToPlainOptions, which takes the same options',
  plainToClassTransformOptions: 'plainToInstanceOptions, which takes the same options',
  errorOverridingMap: 'errorFormatter, a function that receives the error and the default response',
};

/**
 * Stops the server at startup when the options use an option that no longer exists, with its replacement.
 */
function checkRemovedOptions(options: RoutingControllersOptions): void {
  for (const [option, replacement] of Object.entries(REMOVED_OPTIONS)) {
    if ((options as Record<string, unknown>)[option] !== undefined) {
      throw new TypeError(`The ${option} option no longer exists: use ${replacement}.`);
    }
  }
}

/**
 * The options of a server that its driver takes, each with the member of the driver that holds it.
 */
const DRIVER_OPTIONS = { cors: 'cors', multer: 'multer', bodyParser: 'bodyParserOptions' } as const;

/**
 * Stops the server at startup when the options hold one for the driver that the driver did not get. The server
 * factories give them to their driver; an application that creates the driver itself would lose the CORS headers, or
 * the limits of the bodies, without a sign.
 */
function checkDriverOptions(driver: BaseDriver, options: RoutingControllersOptions): void {
  for (const [option, member] of Object.entries(DRIVER_OPTIONS)) {
    const value = (options as Record<string, unknown>)[option];
    if (value !== undefined && value !== (driver as unknown as Record<string, unknown>)[member]) {
      throw new TypeError(
        `The ${option} option is for the driver, which did not get it: give it to the constructor of the driver, as ` +
          `in new KoaDriver(app, router, { ${option} }) or new ExpressDriver(app, { ${option} }).`,
      );
    }
  }
}
