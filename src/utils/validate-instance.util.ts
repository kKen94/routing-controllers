import { validate, type ValidationError, type ValidatorOptions } from '@kken94/class-validator';

/**
 * Validates the instance of a class. A value that is not an object, or is an array, can be no instance: it fails
 * whatever the options, with the unknownValue constraint of class-validator, whose message then says what came in place
 * of the object. The message never quotes the value, which reaches the clients and the logs.
 */
export async function validateInstance(value: unknown, options: ValidatorOptions): Promise<ValidationError[]> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return validate(value, options);
  const errors = await validate(value as object, { ...options, forbidUnknownValues: true });
  for (const { constraints } of errors) {
    // The message is empty when the options dismiss the default messages.
    if (constraints?.unknownValue) constraints.unknownValue = `the value must be an object, not ${kindOf(value)}`;
  }
  return errors;
}

/**
 * What a value that is no object is: 'an array', 'null', 'a string'.
 */
function kindOf(value: unknown): string {
  if (Array.isArray(value)) return 'an array';
  return value === null || value === undefined ? String(value) : `a ${typeof value}`;
}
