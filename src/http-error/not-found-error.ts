import { nameErrorClass } from '../utils/error-class.util.js';
import { HttpError } from './http-error.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Exception for 404 HTTP error: what the request asks for does not exist.
 */
export class NotFoundError extends HttpError {
  static {
    nameErrorClass(this, 'NotFoundError');
  }

  constructor(message?: string, options?: HttpErrorOptions) {
    super(404, message, options);
  }
}
