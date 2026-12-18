import { UnauthorizedError } from '../http-error/unauthorized-error.js';
import { nameErrorClass } from '../utils/error-class.util.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Thrown when the authorizationChecker denies a request to an action that `@Authorized()` guards without roles, and
 * when `@CurrentUser({ required: true })` finds no user.
 */
export class AuthorizationRequiredError extends UnauthorizedError {
  static {
    nameErrorClass(this, 'AuthorizationRequiredError');
  }

  constructor(message?: string, options?: HttpErrorOptions) {
    // The message never names the request: its URL can carry tokens, and the message reaches the client and the logs.
    super(typeof message === 'string' ? message : 'Authorization is required.', options);
  }
}
