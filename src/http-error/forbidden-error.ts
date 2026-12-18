import { nameErrorClass } from '../utils/error-class.util.js';
import { HttpError } from './http-error.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Exception for 403 HTTP error: the client may not do what it asks.
 */
export class ForbiddenError extends HttpError {
  static {
    nameErrorClass(this, 'ForbiddenError');
  }

  constructor(message?: string, options?: HttpErrorOptions) {
    super(403, message, options);
  }
}
