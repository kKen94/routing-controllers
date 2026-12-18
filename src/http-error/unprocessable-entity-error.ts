import { nameErrorClass } from '../utils/error-class.util.js';
import { HttpError } from './http-error.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Exception for 422 HTTP error: the request is well formed, but its content cannot be processed.
 */
export class UnprocessableEntityError extends HttpError {
  static {
    nameErrorClass(this, 'UnprocessableEntityError');
  }

  constructor(message?: string, options?: HttpErrorOptions) {
    super(422, message, options);
  }
}
