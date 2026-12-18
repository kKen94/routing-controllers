import { BadRequestError } from '../http-error/bad-request-error.js';
import { nameErrorClass } from '../utils/error-class.util.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Thrown when the value of a parameter that must be JSON, such as a query parameter of a class type, cannot be parsed.
 */
export class ParameterParseJsonError extends BadRequestError {
  static {
    nameErrorClass(this, 'ParameterParseJsonError');
  }

  constructor(parameterName: string, options?: HttpErrorOptions) {
    // The value stays out of the message: it is raw input, and the message reaches the client and the logs.
    super(`Given parameter ${parameterName} is invalid: its value is not valid JSON.`, options);
  }
}
