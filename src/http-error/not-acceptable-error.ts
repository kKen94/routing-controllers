import { nameErrorClass } from '../utils/error-class.util.js';
import { HttpError } from './http-error.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Exception for 406 HTTP error: no response matches what the request accepts.
 */
export class NotAcceptableError extends HttpError {
  static {
    nameErrorClass(this, 'NotAcceptableError');
  }

  constructor(message?: string, options?: HttpErrorOptions) {
    super(406, message, options);
  }
}
