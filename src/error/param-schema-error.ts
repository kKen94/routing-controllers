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
 * The most issues that an error response gives, and the most characters that their paths and messages take together, as
 * JSON. The validator is any library, so nothing else limits them: the path of each issue repeats the keys above it, so
 * that a body of 100 kB could ask for an answer of 100 MB.
 */
const MOST_ISSUES = 1000;
const MOST_CHARACTERS = 100_000;

/**
 * Thrown when the Standard Schema validator of the `schema` option of a parameter rejects its value. A validator that
 * throws is not a rejection: its error propagates, as a server error.
 */
export class ParamSchemaError extends BadRequestError {
  static {
    nameErrorClass(this, 'ParamSchemaError');
  }

  /**
   * All the issues, as the validator returned them, for the logs and the errorFormatter: their messages may quote the
   * value, even for the parameters whose values the error responses leave out.
   */
  readonly issues: readonly StandardSchemaV1.Issue[];

  /**
   * The first issues as the error responses give them: the path of each, with the keys of its segments, and its
   * message, which is `'is invalid'` for the headers, the cookies, the session and the state. At most 1,000, and no more
   * than 100,000 characters of paths and messages; the first issue is always there, and each one is whole.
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
    this.errors = firstOf(errors);
    if (param.name !== undefined) this.paramName = param.name;
  }

  /**
   * The problem details of every HttpError, with the issues, and the name of the parameter when it has one.
   */
  override toProblemDetails(): ProblemDetails & {
    /** The first issues, as {@link ParamSchemaError.errors} holds them. */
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
    /** The first issues, as {@link ParamSchemaError.errors} holds them. */
    errors: SchemaIssue[];
    /** The name of the parameter, when it has one. */
    paramName?: string;
  } {
    return this.toProblemDetails();
  }
}

/**
 * The first issues, up to the limits of an error response.
 */
function firstOf(errors: readonly SchemaIssue[]): SchemaIssue[] {
  const first: SchemaIssue[] = [];
  let characters = 0;
  for (const error of errors.slice(0, MOST_ISSUES)) {
    characters += JSON.stringify([error.path, error.message]).length;
    if (characters > MOST_CHARACTERS && first.length > 0) break;
    first.push(error);
  }
  return first;
}

/**
 * The key of a segment of the path of an issue, as JSON holds it: a number stays a number, a symbol becomes its
 * description, such as `Symbol(id)`, and a segment object gives its key.
 */
function keyOf(segment: PropertyKey | StandardSchemaV1.PathSegment): string | number {
  const key = typeof segment === 'object' ? segment.key : segment;
  return typeof key === 'number' ? key : String(key);
}
