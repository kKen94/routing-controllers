import { BadRequestError } from '../http-error/bad-request-error.js';
import type { ProblemDetails } from '../interfaces/problem-details.interface.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { nameErrorClass } from '../utils/error-class.util.js';
import { paramClause } from '../utils/param-clause.util.js';

/**
 * Thrown when the value of a parameter is nested deeper than class-transformer builds or class-validator validates:
 * their `maxDepth` option, 64 levels by default, as in the `plainToInstanceOptions` and `validation` options of the
 * server. A value so deep is no data that an action expects, but a request made to overflow the stack of the server.
 * Its `cause` is the error of class-transformer (`MaxDepthExceededError`) or class-validator
 * (`ValidationDepthExceededError`).
 */
export class ParamDepthExceededError extends BadRequestError {
  static {
    nameErrorClass(this, 'ParamDepthExceededError');
  }

  /**
   * The limit that the value went past: the `maxDepth` option of class-transformer or class-validator.
   */
  maxDepth: number;

  /**
   * The name of the parameter, for the decorators that take one.
   */
  declare paramName?: string;

  constructor(param: ParamMetadata, maxDepth: number, options?: ErrorOptions) {
    // The message names the limit, never the value: it is raw input, and the message reaches the client and the logs.
    super(`${paramClause(param, 'invalid')}: it is nested more than ${String(maxDepth)} levels deep.`, options);

    this.maxDepth = maxDepth;
    if (param.name !== undefined) this.paramName = param.name;
  }

  /**
   * The problem details of every HttpError, with the name of the parameter when it has one.
   */
  override toProblemDetails(): ProblemDetails & {
    /** The name of the parameter, when it has one. */
    paramName?: string;
  } {
    const body = super.toProblemDetails();
    return this.paramName === undefined ? body : { ...body, paramName: this.paramName };
  }

  /**
   * The body of the JSON error responses: its problem details.
   */
  toJSON(): ProblemDetails & {
    /** The name of the parameter, when it has one. */
    paramName?: string;
  } {
    return this.toProblemDetails();
  }
}
