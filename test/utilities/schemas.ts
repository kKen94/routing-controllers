import type { StandardJSONSchemaV1, StandardSchemaV1 } from '../../src';

/**
 * What the check of a validator returns: the output, or the issues.
 */
export type CheckResult<Output> = { value: Output } | { issues: StandardSchemaV1.Issue[] };

/**
 * A Standard Schema validator made of a function, as the libraries make them: it answers at once, or with a promise
 * when `async` is set, and it describes its values with `jsonSchema`, the input schema of Standard JSON Schema, when
 * one is given.
 */
export function standardSchema<Output>(
  check: (value: unknown) => CheckResult<Output>,
  options: { async?: boolean; jsonSchema?: StandardJSONSchemaV1.Converter['input'] } = {},
): StandardSchemaV1<unknown, Output> {
  const { async = false, jsonSchema } = options;
  return {
    '~standard': {
      version: 1,
      vendor: 'tests',
      validate: (value: unknown) => (async ? Promise.resolve(check(value)) : check(value)),
      ...(jsonSchema === undefined ? {} : { jsonSchema: { input: jsonSchema, output: jsonSchema } }),
    },
  };
}

/**
 * A validator that accepts every value as it is.
 */
export function anything(): StandardSchemaV1 {
  return standardSchema(value => ({ value }));
}
