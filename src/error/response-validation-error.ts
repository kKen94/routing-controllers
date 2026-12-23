import type { ValidationError } from '@kken94/class-validator';
import { nameErrorClass } from '../utils/error-class.util.js';
import { isSharedInstance } from '../utils/shared-class.util.js';
import { describeValidation } from '../utils/validation-failures.util.js';

/**
 * Thrown, with the `responseValidation` option, when the result of an action does not match the classes of its
 * `@ResponseSchema()`. It is a fault of the server, not of the request, and not an HttpError: the client gets the
 * generic 500, and the `errorFormatter`, which receives the error, is the place to log it.
 */
export class ResponseValidationError extends Error {
  static {
    nameErrorClass(this, 'ResponseValidationError');
  }

  /**
   * Also recognizes the errors of the other build of the library, which an application may load too.
   */
  static override [Symbol.hasInstance](value: unknown): boolean {
    return isSharedInstance(this, value);
  }

  /**
   * The errors that class-validator returned for the first class of the `@ResponseSchema()` that the result had to
   * match, with the names and the values that would have gone out. For an array, one error per invalid item, whose
   * property is its position.
   */
  readonly errors: ValidationError[];

  /**
   * @param action The action, as `UserController.get`.
   * @param errors The errors of class-validator.
   */
  constructor(action: string, errors: ValidationError[], options?: ErrorOptions) {
    super(describeValidation(`The result of ${action} does not match its @ResponseSchema()`, errors), options);
    this.errors = errors;
  }
}
