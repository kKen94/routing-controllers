import { nameErrorClass } from '../utils/error-class.util.js';
import { HttpError } from './http-error.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Exception for 405 HTTP error: the method of the request is not allowed on its route. RFC 9110 requires the `Allow`
 * header in its response, with the methods that the route takes: give it with the `headers` option, as
 * `new MethodNotAllowedError('Use GET.', { headers: { Allow: 'GET, HEAD' } })`.
 */
export class MethodNotAllowedError extends HttpError {
  static {
    nameErrorClass(this, 'MethodNotAllowedError');
  }

  constructor(message?: string, options?: HttpErrorOptions) {
    super(405, message, options);
  }
}
