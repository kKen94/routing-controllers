import { BadRequestError } from '../http-error/bad-request-error.js';
import type { ProblemDetails } from '../interfaces/problem-details.interface.js';
import type { SchemaIssue } from '../interfaces/schema-issue.interface.js';
import type { StandardSchemaV1 } from '../interfaces/standard-schema.type.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { nameErrorClass } from '../utils/error-class.util.js';
import { hidesValues } from '../utils/hidden-values.util.js';
import { paramClause } from '../utils/param-clause.util.js';
import { describeIssues } from '../utils/validation-failures.util.js';

/**
 * Thrown when the Standard Schema validator of the `schema` option of a parameter rejects its value. A validator that
 * throws is not a rejection: its error propagates, as a server error.
 */
export class ParamSchemaError extends BadRequestError {
  static {
    nameErrorClass(this, 'ParamSchemaError');
  }

  /**
   * The issues as the validator returned them, for the logs and the errorFormatter: their messages may quote the
   * value, even for the parameters whose values the error responses leave out.
   */
  readonly issues: readonly StandardSchemaV1.Issue[];

  /**
   * The issues as the error responses give them: the path of each, with the keys of its segments, and its message,
   * which is `'is invalid'` for the headers, the cookies, the session and the state.
   */
  readonly errors: SchemaIssue[];

  /**
   * The name of the parameter, for the decorators that take one.
   */
  declare paramName?: string;

  constructor(param: ParamMetadata, issues: readonly StandardSchemaV1.Issue[]) {
    const errors = issues.map(issue => ({
      path: (issue.path ?? []).map(keyOf),
      message: hidesValues(param.type) ? 'is invalid' : issue.message,
    }));
    // The message lists the paths of the issues, never their messages, which a library may fill with the value.
    super(
      describeIssues(
        paramClause(param, 'invalid'),
        errors.map(error => error.path),
      ),
    );

    this.issues = issues;
    this.errors = errors;
    if (param.name !== undefined) this.paramName = param.name;
  }

  /**
   * The problem details of every HttpError, with the issues, and the name of the parameter when it has one.
   */
  override toProblemDetails(): ProblemDetails & {
    /** The issues as the error responses give them, as {@link ParamSchemaError.errors} holds them. */
    errors: SchemaIssue[];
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
    /** The issues as the error responses give them, as {@link ParamSchemaError.errors} holds them. */
    errors: SchemaIssue[];
    /** The name of the parameter, when it has one. */
    paramName?: string;
  } {
    return this.toProblemDetails();
  }
}

/**
 * The key of a segment of the path of an issue, as JSON holds it: a number stays a number, a symbol becomes its
 * description, such as `Symbol(id)`, and a segment object gives its key.
 */
function keyOf(segment: PropertyKey | StandardSchemaV1.PathSegment): string | number {
  const key = typeof segment === 'object' ? segment.key : segment;
  return typeof key === 'number' ? key : String(key);
}
