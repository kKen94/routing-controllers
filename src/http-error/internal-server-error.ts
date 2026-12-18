import { nameErrorClass } from '../utils/error-class.util.js';
import { HttpError } from './http-error.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Exception for 500 HTTP error: the server failed. Its message is sent to the client, unlike the errors that are not an
 * HttpError, which the default error handler answers with a generic 500.
 */
export class InternalServerError extends HttpError {
  static {
    nameErrorClass(this, 'InternalServerError');
  }

  constructor(message?: string, options?: HttpErrorOptions) {
    super(500, message, options);
  }
}
