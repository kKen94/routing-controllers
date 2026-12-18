import { plainToInstance } from '@kken94/class-transformer';
import { validate, ValidationError, type ValidatorOptions } from '@kken94/class-validator';
import { ResponseValidationError } from '../error/response-validation-error.js';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { ActionMetadata } from '../metadata/action-metadata.js';
import type { ResponseSchemaEntry } from '../openapi/interfaces/response-schema-entry.interface.js';
import { isBuiltInType } from '../utils/design-types.util.js';

/**
 * A class that a successful response of an action must match, from a `@ResponseSchema()`.
 */
interface ResponseClass {
  readonly type: AnyClass;
  readonly isArray: boolean;
}

/**
 * The classes that a successful response of an action must match: at least one.
 */
export type ResponseClasses = readonly [ResponseClass, ...ResponseClass[]];

/**
 * The classes that the successful JSON response of an action must match, as the OpenAPI document describes them, or
 * undefined when there are none: the `@ResponseSchema()` entries of the controller and of the action for the status
 * of its success, from `@HttpCode()` or 200, by the most precise key that has entries (the code, then its range such
 * as `2XX`, then `default`), and for a JSON media type. Entries that name a schema of the document, or a type of the
 * runtime such as String, have no class to validate with, and are left out. A redirect or a rendered template sends
 * no JSON, whatever the result.
 */
export function responseClassesOf(action: ActionMetadata): ResponseClasses | undefined {
  if (action.redirect !== undefined || action.renderedTemplate !== undefined) return undefined;
  const status = String(action.successHttpCode ?? 200);
  const mediaType =
    action.headers['Content-type'] ?? (action.isJsonTyped ? 'application/json' : 'text/html; charset=utf-8');
  const entries = [...action.controllerMetadata.openApis, ...action.openApis]
    .filter(entry => entry.type === 'response-schema')
    .map(entry => entry.value as ResponseSchemaEntry)
    .filter(entry => isJsonMediaType(entry.options.contentType ?? mediaType));
  const keyOf = (entry: ResponseSchemaEntry): string => String(entry.options.statusCode ?? status);
  for (const key of [status, `${status.charAt(0)}XX`, 'default']) {
    const matching = entries.filter(entry => keyOf(entry) === key);
    if (matching.length > 0) {
      const [first, ...others] = matching.flatMap(({ type, options }) =>
        typeof type === 'function' && !isBuiltInType(type) ? [{ type, isArray: options.isArray === true }] : [],
      );
      return first === undefined ? undefined : [first, ...others];
    }
  }
  return undefined;
}

/**
 * Validates the value that an action sends against the classes of its `@ResponseSchema()`: it matches when it
 * matches one of them. The value is the plain object or array that goes out, which is made an instance of each class
 * before its validation.
 *
 * @throws ResponseValidationError when it matches none, with the errors of the first class.
 */
export async function validateResponse(
  value: unknown,
  action: ActionMetadata,
  [first, ...others]: ResponseClasses,
  options: ValidatorOptions,
): Promise<void> {
  const errors = await errorsAgainst(value, first, options);
  if (errors.length === 0) return;
  for (const other of others) {
    if ((await errorsAgainst(value, other, options)).length === 0) return;
  }
  throw new ResponseValidationError(`${action.controllerMetadata.target.name}.${action.method}`, errors);
}

/**
 * Whether a media type is JSON: application/json, or a type with the +json suffix such as
 * application/problem+json.
 */
function isJsonMediaType(mediaType: string): boolean {
  const essence = mediaType.replace(/;.*$/s, '').trim().toLowerCase();
  return essence === 'application/json' || (essence.startsWith('application/') && essence.endsWith('+json'));
}

/**
 * The errors of a value against one class of a `@ResponseSchema()`.
 */
function errorsAgainst(
  value: unknown,
  { type, isArray }: ResponseClass,
  options: ValidatorOptions,
): Promise<ValidationError[]> {
  return isArray ? validateList(value, type, options) : validateItem(value, type, options);
}

/**
 * The errors of an array response: one per invalid item, whose property is the index of the item, as class-validator
 * gives them for the items of an array property; or one, with the isArray constraint, when the value is no array.
 */
async function validateList(value: unknown, type: AnyClass, options: ValidatorOptions): Promise<ValidationError[]> {
  if (!Array.isArray(value)) {
    const error = new ValidationError();
    error.property = '';
    error.constraints = { isArray: 'the result must be an array' };
    error.children = [];
    return [error];
  }
  const errors: ValidationError[] = [];
  for (const [index, item] of (value as unknown[]).entries()) {
    const children = await validateItem(item, type, options);
    if (children.length === 0) continue;
    const error = new ValidationError();
    error.property = String(index);
    error.children = children;
    error.constraints = {};
    errors.push(error);
  }
  return errors;
}

/**
 * The errors of one value against one class. A value that is no object fails with the unknownValue constraint of
 * class-validator, as a parameter does.
 */
async function validateItem(value: unknown, type: AnyClass, options: ValidatorOptions): Promise<ValidationError[]> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return validate(value as object, { ...options, forbidUnknownValues: true });
  }
  // The classes of @ResponseSchema() are those of the responses, which the application instantiates, and which
  // class-transformer creates with no arguments.
  return validate(plainToInstance(type as new () => object, value), options);
}
