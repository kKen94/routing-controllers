import { Validator } from '@seriousme/openapi-schema-validator';
import type { RoutingControllersOptions } from '../../src';
import {
  routingControllersToSpec,
  type HttpMethod,
  type OpenApiDocument,
  type OpenApiOptions,
  type OperationObject,
  type RequestBodyObject,
  type ResponseObject,
} from '../../src/openapi';
import { defined } from './defined';

/**
 * Checks a document against the JSON schema of its OpenAPI version, and checks that its references resolve.
 */
async function expectValidDocument(document: OpenApiDocument): Promise<void> {
  // The validator keeps the document it reads: a copy leaves the one under test as it is.
  const result = await new Validator().validate(structuredClone(document) as unknown as Record<string, unknown>);
  // The errors come first, so that a failure shows them.
  expect(result.errors ?? []).toEqual([]);
  expect(result.valid).toBe(true);
}

/**
 * Generates the document of the given options and checks that it is a valid OpenAPI 3.1 document.
 */
export async function documentOf(
  routing: RoutingControllersOptions,
  options?: OpenApiOptions,
): Promise<OpenApiDocument> {
  const document = routingControllersToSpec(routing, options);
  await expectValidDocument(document);
  return document;
}

/**
 * The operations of a document by operationId.
 */
export function operationsById(document: OpenApiDocument): Record<string, OperationObject> {
  const operations: Record<string, OperationObject> = {};
  for (const pathItem of Object.values(document.paths ?? {})) {
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method];
      if (operation?.operationId !== undefined) operations[operation.operationId] = operation;
    }
  }
  return operations;
}

const HTTP_METHODS: readonly HttpMethod[] = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

/**
 * The error responses that the generator adds to every operation of a JSON action: the problem details of the default
 * error handler.
 */
export const JSON_ERROR_RESPONSES = {
  '4XX': {
    description: 'Client error',
    content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/ProblemDetails' } } },
  },
  '5XX': {
    description: 'Server error',
    content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/ProblemDetails' } } },
  },
};

/**
 * The error responses that the generator adds to every operation of an action that is not JSON: text.
 */
export const TEXT_ERROR_RESPONSES = {
  '4XX': { description: 'Client error', content: { 'text/plain': { schema: { type: 'string' } } } },
  '5XX': { description: 'Server error', content: { 'text/plain': { schema: { type: 'string' } } } },
};

/**
 * The component schemas of a document but those of the error bodies, ProblemDetails, ValidationError and SchemaIssue,
 * which the generator adds to every document with a JSON action: the schemas of the classes.
 */
export function classSchemasOf(document: OpenApiDocument): Record<string, unknown> {
  const { ProblemDetails, ValidationError, SchemaIssue, ...schemas } = document.components?.schemas ?? {};
  void ProblemDetails;
  void ValidationError;
  void SchemaIssue;
  return schemas;
}

/**
 * The error that a function throws, to check its message and its cause apart: toThrow() compares the cause too.
 */
export function thrownBy(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) return error;
    throw new Error(`The function threw ${String(error)}, which is not an Error.`, { cause: error });
  }
  throw new Error('The function threw nothing.');
}

/**
 * The response of an operation for a status, which the generator never writes as a reference. The operation comes from
 * {@link operationsById}, where it may be missing.
 */
export function responseOf(operation: OperationObject | undefined, status: string): ResponseObject {
  return defined(operation, 'The operation').responses?.[status] as ResponseObject;
}

/**
 * The request body of an operation, which the generator never writes as a reference. The operation comes from
 * {@link operationsById}, where it may be missing.
 */
export function requestBodyOf(operation: OperationObject | undefined): RequestBodyObject {
  return defined(operation, 'The operation').requestBody as RequestBodyObject;
}
