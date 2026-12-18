import { nameErrorClass } from '../utils/error-class.util.js';
import { HttpError } from './http-error.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Exception for 413 HTTP error: a request body or an upload over its limit.
 */
export class PayloadTooLargeError extends HttpError {
  static {
    nameErrorClass(this, 'PayloadTooLargeError');
  }

  constructor(message?: string, options?: HttpErrorOptions) {
    super(413, message, options);
  }
}
