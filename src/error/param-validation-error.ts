import type { ValidationError } from '@kken94/class-validator';
import { BadRequestError } from '../http-error/bad-request-error.js';
import type { ProblemDetails } from '../interfaces/problem-details.interface.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { nameErrorClass } from '../utils/error-class.util.js';
import { jsonWithBigInts } from '../utils/json-with-big-ints.util.js';
import { paramClause } from '../utils/param-clause.util.js';
import { describeValidation } from '../utils/validation-failures.util.js';

/**
 * Thrown when the value of a parameter fails its validation, or when a function of `@Transform()` refuses it with a
 * `TransformationError`. A validator that throws anything is not a validation failure: its error propagates, as a server
 * error.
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
   * has one. `JSON.stringify()` takes them whatever the client sent.
   */
  override toProblemDetails(): ProblemDetails & {
    /** The {@link ParamValidationError.errors}, as JSON writes them: a `bigint` is the text of its digits. */
    errors: ValidationError[];
    /** The name of the parameter, when it has one. */
    paramName?: string;
  } {
    const body = { ...super.toProblemDetails(), errors: jsonErrors(this.errors) };
    return this.paramName === undefined ? body : { ...body, paramName: this.paramName };
  }

  /**
   * The body of the JSON error responses: its problem details.
   */
  toJSON(): ProblemDetails & {
    /** The {@link ParamValidationError.errors}, as JSON writes them: a `bigint` is the text of its digits. */
    errors: ValidationError[];
    /** The name of the parameter, when it has one. */
    paramName?: string;
  } {
    return this.toProblemDetails();
  }
}

/**
 * The errors of a validation as plain JSON, which `JSON.stringify()` writes without failing: a `bigint` is its decimal
 * text. When JSON cannot write what the errors show, such as lists nested so deep that they exhaust the stack, they go
 * without it: the client learns what is wrong all the same.
 */
function jsonErrors(errors: ValidationError[]): ValidationError[] {
  let text: string | undefined;
  try {
    text = jsonWithBigInts(errors);
  } catch {
    text = jsonWithBigInts(withoutValues(errors));
  }
  return JSON.parse(String(text)) as ValidationError[];
}

function withoutValues(errors: readonly ValidationError[]): object[] {
  return errors.map(({ property, constraints, children = [] }) => ({
    property,
    ...(constraints !== undefined && { constraints }),
    children: withoutValues(children),
  }));
}
