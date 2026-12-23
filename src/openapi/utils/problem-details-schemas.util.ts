/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import type { ResponseObject, SchemaObject } from '../interfaces/open-api-document.interface.js';
import { schemaRef } from './references.util.js';

/**
 * The name of the component schema of the JSON error bodies.
 */
const PROBLEM_DETAILS_SCHEMA = 'ProblemDetails';

/**
 * The name of the component schema of the items of their `errors` member for class-validator.
 */
const VALIDATION_ERROR_SCHEMA = 'ValidationError';

/**
 * The name of the component schema of the items of their `errors` member for a Standard Schema validator.
 */
const SCHEMA_ISSUE_SCHEMA = 'SchemaIssue';

/**
 * The names of the component schemas of the JSON error bodies.
 */
export const ERROR_SCHEMA_NAMES: ReadonlySet<string> = new Set([
  PROBLEM_DETAILS_SCHEMA,
  VALIDATION_ERROR_SCHEMA,
  SCHEMA_ISSUE_SCHEMA,
]);

/**
 * The component schemas of the JSON error bodies: the problem details of RFC 9457 that the default error handler
 * sends, with the members that routing-controllers adds, and the errors of class-validator or the issues of a
 * Standard Schema validator in the 400 of a parameter. Their members are not all required, so that a body with more,
 * from an errorFormatter or from the toJSON() of an HttpError, still matches.
 */
function problemDetailsSchemas(): Record<string, SchemaObject> {
  return {
    [PROBLEM_DETAILS_SCHEMA]: problemDetailsSchema(),
    [VALIDATION_ERROR_SCHEMA]: validationErrorSchema(),
    [SCHEMA_ISSUE_SCHEMA]: schemaIssueSchema(),
  };
}

function problemDetailsSchema(): SchemaObject {
  return {
    type: 'object',
    description: 'A problem details object of RFC 9457, the body of the JSON error responses.',
    properties: {
      type: {
        type: 'string',
        format: 'uri-reference',
        description:
          'A URI that identifies the type of the problem: about:blank, the problem that the status describes, ' +
          'unless the error declares another.',
      },
      title: { type: 'string', description: 'The reason phrase of the status, such as Not Found.' },
      status: { type: 'integer', minimum: 400, maximum: 599, description: 'The status of the response.' },
      detail: { type: 'string', description: 'What went wrong, for the client.' },
      name: { type: 'string', description: 'The name of the error, such as NotFoundError.' },
      paramName: { type: 'string', description: 'The name of the parameter whose value is not valid.' },
      errors: {
        type: 'array',
        description:
          'The errors of the validation of a parameter: those of class-validator, or the issues of the Standard ' +
          'Schema validator of its schema option, as the name of the error tells.',
        items: { anyOf: [{ $ref: schemaRef(VALIDATION_ERROR_SCHEMA) }, { $ref: schemaRef(SCHEMA_ISSUE_SCHEMA) }] },
      },
    },
    required: ['type', 'status', 'name'],
  };
}

function validationErrorSchema(): SchemaObject {
  return {
    type: 'object',
    description: 'An error of class-validator, for a property of the value of a parameter.',
    properties: {
      property: {
        type: 'string',
        description:
          'The name of the property in the request, or the position of an item of a list; empty for an error about an ' +
          'object as a whole.',
      },
      value: { description: 'The value that the request gave it, unless the validationError option leaves it out.' },
      constraints: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description: 'The message of each constraint that the value fails, by the name of the constraint.',
      },
      constraintValues: {
        type: 'object',
        additionalProperties: { type: 'array', items: {} },
        description:
          'The values of each constraint that the value fails, such as the limits of a length, by the name of the ' +
          'constraint: only when the validationError option asks for them.',
      },
      contexts: {
        type: 'object',
        description: 'The context of each constraint that the value fails and that has one.',
      },
      children: {
        type: 'array',
        description: 'The errors inside the value: those of a nested object, or of the items of a list.',
        items: { $ref: schemaRef(VALIDATION_ERROR_SCHEMA) },
      },
    },
    required: ['property'],
  };
}

function schemaIssueSchema(): SchemaObject {
  return {
    type: 'object',
    description: 'An issue of the Standard Schema validator of a parameter.',
    properties: {
      path: {
        type: 'array',
        items: { type: ['string', 'integer'] },
        description: 'The keys from the value of the parameter to the part with the issue: empty for the value itself.',
      },
      message: { type: 'string', description: 'The message of the validator.' },
    },
    required: ['path', 'message'],
  };
}

/**
 * The component schemas of a document, with those of the JSON error bodies when its operations refer to them. The
 * schemas of the classes keep their names: a class of the application named ProblemDetails, ValidationError or
 * SchemaIssue describes them instead.
 */
export function withProblemDetails(schemas: Record<string, SchemaObject>, paths: object): Record<string, SchemaObject> {
  if (!JSON.stringify(paths).includes(JSON.stringify(schemaRef(PROBLEM_DETAILS_SCHEMA)))) return schemas;
  const added = Object.entries(problemDetailsSchemas()).filter(([name]) => !Object.hasOwn(schemas, name));
  return { ...schemas, ...Object.fromEntries(added) };
}

/**
 * The error responses of an operation, by range: the problem details of a JSON action, as
 * `application/problem+json`, and the text of the others.
 */
export function errorResponses(json: boolean): [string, ResponseObject][] {
  const content = (): ResponseObject['content'] =>
    json
      ? { 'application/problem+json': { schema: { $ref: schemaRef(PROBLEM_DETAILS_SCHEMA) } } }
      : { 'text/plain': { schema: { type: 'string' } } };
  return [
    ['4XX', { description: 'Client error', content: content() }],
    ['5XX', { description: 'Server error', content: content() }],
  ];
}
