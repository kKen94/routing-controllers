import { nameErrorClass } from '../utils/error-class.util.js';
import { HttpError } from './http-error.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Exception for 401 HTTP error: the request needs an authenticated client. RFC 9110 requires a `WWW-Authenticate`
 * header in its response, with a challenge of the scheme that the client must use: give it with the `headers` option,
 * or once for every 401 with the `authorizationChallenge` option of the server.
 */
export class UnauthorizedError extends HttpError {
  static {
    nameErrorClass(this, 'UnauthorizedError');
  }

  constructor(message?: string, options?: HttpErrorOptions) {
    super(401, message, options);
  }
}
