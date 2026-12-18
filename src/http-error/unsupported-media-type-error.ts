import { nameErrorClass } from '../utils/error-class.util.js';
import { HttpError } from './http-error.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Exception for 415 HTTP error: a request body of a media type that the action does not take, such as a form sent to
 * an action that parses JSON.
 */
export class UnsupportedMediaTypeError extends HttpError {
  static {
    nameErrorClass(this, 'UnsupportedMediaTypeError');
  }

  constructor(message?: string, options?: HttpErrorOptions) {
    super(415, message, options);
  }
}
