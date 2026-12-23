import type { ValidationError } from '@kken94/class-validator';
import { BadRequestError } from '../http-error/bad-request-error.js';
import type { ProblemDetails } from '../interfaces/problem-details.interface.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { nameErrorClass } from '../utils/error-class.util.js';
import { paramClause } from '../utils/param-clause.util.js';
import { describeValidation } from '../utils/validation-failures.util.js';

/**
 * Thrown when the value of a parameter fails its validation. A validator that throws is not a validation failure: its
 * error propagates, as a server error.
 */
export class ParamValidationError extends BadRequestError {
  static {
    nameErrorClass(this, 'ParamValidationError');
  }

  /**
   * The errors that class-validator returned, with the names and the values that the client sent: a level for each key
   * and for each position. For an array of instances, one error per invalid item, whose property is its position.
   */
  errors: ValidationError[];

  /**
   * The name of the parameter, for the decorators that take one.
   */
  declare paramName?: string;

  constructor(param: ParamMetadata, errors: ValidationError[]) {
    // The message lists the failed properties, so that it says what is wrong in a text response and in the logs too.
    super(describeValidation(paramClause(param, 'invalid'), errors));

    this.errors = errors;
    if (param.name !== undefined) this.paramName = param.name;
  }

  /**
   * The problem details of every HttpError, with the errors of class-validator, and the name of the parameter when it
   * has one.
   */
  override toProblemDetails(): ProblemDetails & {
    /** The errors that class-validator returned, as {@link ParamValidationError.errors} holds them. */
    errors: ValidationError[];
    /** The name of the parameter, when it has one. */
    paramName?: string;
  } {
    const body = { ...super.toProblemDetails(), errors: this.errors };
    return this.paramName === undefined ? body : { ...body, paramName: this.paramName };
  }

  /**
   * The body of the JSON error responses: its problem details.
   */
  toJSON(): ProblemDetails & {
    /** The errors that class-validator returned, as {@link ParamValidationError.errors} holds them. */
    errors: ValidationError[];
    /** The name of the parameter, when it has one. */
    paramName?: string;
  } {
    return this.toProblemDetails();
  }
}
