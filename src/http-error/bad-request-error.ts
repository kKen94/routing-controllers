import { nameErrorClass } from '../utils/error-class.util.js';
import { HttpError } from './http-error.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Exception for 400 HTTP error: the request is malformed or invalid.
 */
export class BadRequestError extends HttpError {
  static {
    nameErrorClass(this, 'BadRequestError');
  }

  constructor(message?: string, options?: HttpErrorOptions) {
    super(400, message, options);
  }
}
