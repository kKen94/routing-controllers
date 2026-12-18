import { NotFoundError } from '../http-error/not-found-error.js';
import type { Action } from '../interfaces/action.interface.js';
import type { ActionMetadata } from '../metadata/action-metadata.js';

/**
 * The status of the successful response of an action, which both drivers decide by these rules:
 *
 * - an error class of `@OnUndefined()` or `@OnNull()` is thrown for its result, whatever the action;
 * - a redirect of `@Redirect()` has the 3xx status of `@HttpCode()`, else 302;
 * - a page of `@Render()` has the status of `@HttpCode()`, if any;
 * - for the other actions, `undefined` has the status of `@OnUndefined()` or of the `undefinedResultCode` default, and
 *   without one is a NotFoundError; `null` has the status of `@OnNull()` or of the `nullResultCode` default, else 204,
 *   whatever `@HttpCode()` says; any other result has the status of `@HttpCode()`, if any.
 *
 * The statuses of `@OnUndefined()`, `@OnNull()` and of their defaults never apply to redirects and pages, which always
 * send their Location or their page.
 *
 * @returns The status, or undefined to keep the 200 of the framework.
 */
export function resultStatus(result: unknown, action: ActionMetadata, options: Action): number | undefined {
  const resultCode = codeOf(result, action);
  if (typeof resultCode === 'function') {
    // The error class receives the action as its only argument, as in 0.x: the classes of the library, whose first
    // parameter is a message, ignore it.
    const ErrorClass = resultCode as new (action: Action) => Error;
    throw new ErrorClass(options);
  }
  if (action.redirect) return redirectStatus(action.successHttpCode);
  if (action.renderedTemplate) return action.successHttpCode;
  if (result === undefined) {
    if (resultCode === undefined) throw new NotFoundError();
    return resultCode;
  }
  if (result === null) return resultCode ?? 204;
  return action.successHttpCode;
}

/**
 * The status, or the error class, that an action gives an `undefined` or a `null` result, if any.
 */
function codeOf(result: unknown, action: ActionMetadata): ActionMetadata['undefinedResultCode'] {
  if (result === undefined) return action.undefinedResultCode;
  if (result === null) return action.nullResultCode;
  return undefined;
}

/**
 * The status of a redirect: the one of `@HttpCode()` when it is a 3xx, such as 301, 307 or 308, else 302. A 307 or a
 * 308 keeps the method and the body of the request, which a 302 lets the client change to GET.
 */
function redirectStatus(successHttpCode: number | undefined): number {
  return successHttpCode !== undefined && successHttpCode >= 300 && successHttpCode <= 399 ? successHttpCode : 302;
}
