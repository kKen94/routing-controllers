import { ForbiddenError } from '../http-error/forbidden-error.js';
import { nameErrorClass } from '../utils/error-class.util.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Thrown when the authorizationChecker denies a request to an action that `@Authorized()` restricts to roles.
 */
export class AccessDeniedError extends ForbiddenError {
  static {
    nameErrorClass(this, 'AccessDeniedError');
  }

  constructor(message?: string, options?: HttpErrorOptions) {
    // The message never names the request: its URL can carry tokens, and the message reaches the client and the logs.
    super(typeof message === 'string' ? message : 'Access is denied.', options);
  }
}
