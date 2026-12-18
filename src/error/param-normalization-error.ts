import { BadRequestError } from '../http-error/bad-request-error.js';
import { nameErrorClass } from '../utils/error-class.util.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Thrown when the value of a parameter cannot be converted to its type, such as a query parameter declared as a number
 * that is not one.
 */
export class ParamNormalizationError extends BadRequestError {
  static {
    nameErrorClass(this, 'ParamNormalizationError');
  }

  constructor(parameterName: string, parameterType: string, options?: HttpErrorOptions) {
    // The value stays out of the message: it is raw input, and the message reaches the client and the logs.
    super(`Given parameter ${parameterName} is invalid: its value cannot be parsed into ${parameterType}.`, options);
  }
}
