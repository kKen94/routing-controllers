import {
  type ClassTransformOptions,
  MaxDepthExceededError,
  plainToInstance,
  TransformationError,
} from '@kken94/class-transformer';
import { ValidationError, type ValidatorOptions } from '@kken94/class-validator';
import { ResponseValidationError } from '../error/response-validation-error.js';
import type { Action } from '../interfaces/action.interface.js';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { ActionMetadata } from '../metadata/action-metadata.js';
import type { ResponseSchemaEntry } from '../openapi/interfaces/response-schema-entry.interface.js';
import { nameOfAction } from '../utils/class-name.util.js';
import { clientErrors } from '../utils/client-errors.util.js';
import { isApplicationClass } from '../utils/design-types.util.js';
import { isJsonMediaType, successMediaType } from '../utils/media-type.util.js';
import { ownValue } from '../utils/own-value.util.js';
import { type ClassNames, OWN_NAMES, plainNames } from '../utils/plain-names.util.js';
import { errorOfTransformation } from '../utils/transformation-error.util.js';
import { validateInstance } from '../utils/validate-instance.util.js';
import { errorsOfItems } from './list-errors.js';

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
type ResponseClasses = readonly [ResponseClass, ...ResponseClass[]];

/**
 * How the result of an action is validated.
 */
export interface ResponseCheck {
  /**
   * The classes that it may match.
   */
  readonly classes: ResponseClasses;

  /**
   * The options of the validation, from the `responseValidation` option.
   */
  readonly validation: ValidatorOptions;

  /**
   * The options with which class-transformer made what goes out of the result; undefined when it left it as it is.
   */
  readonly transform: ClassTransformOptions | undefined;

  /**
   * The action of the request, the `context` of the transforms and of the rules.
   */
  readonly context: Action;
}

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
  const mediaType = successMediaType(action);
  const entries = [...action.controllerMetadata.openApis, ...action.openApis]
    .filter(entry => entry.type === 'response-schema')
    .map(entry => entry.value as ResponseSchemaEntry)
    .filter(entry => isJsonMediaType(entry.options.contentType ?? mediaType));
  const keyOf = (entry: ResponseSchemaEntry): string => String(entry.options.statusCode ?? status);
  for (const key of [status, `${status.charAt(0)}XX`, 'default']) {
    const matching = entries.filter(entry => keyOf(entry) === key);
    if (matching.length > 0) {
      const [first, ...others] = matching.flatMap(({ type, options }) =>
        typeof type === 'function' && isApplicationClass(type) ? [{ type, isArray: options.isArray === true }] : [],
      );
      return first === undefined ? undefined : [first, ...others];
    }
  }
  return undefined;
}

/**
 * Validates the value that an action sends against the classes of its `@ResponseSchema()`: it matches when it
 * matches one of them. The value is the plain object or array that goes out, which is made an instance of each class
 * before its validation, by the names that it has.
 *
 * @param first - The position of the first item of a list that goes out in parts, each validated on its own: the
 * errors name it.
 * @throws ResponseValidationError when it matches none, with the errors of the first class.
 */
export async function validateResponse(
  value: unknown,
  action: ActionMetadata,
  check: ResponseCheck,
  first = 0,
): Promise<void> {
  const [main, ...others] = check.classes;
  const errors = await errorsAgainst(value, main, check, first);
  if (errors.length === 0) return;
  for (const other of others) {
    if ((await errorsAgainst(value, other, check, first)).length === 0) return;
  }
  throw new ResponseValidationError(nameOfAction(action), errors);
}

/**
 * The errors of a value against one class of a `@ResponseSchema()`.
 */
function errorsAgainst(
  value: unknown,
  { type, isArray }: ResponseClass,
  check: ResponseCheck,
  first: number,
): Promise<ValidationError[]> {
  return isArray ? errorsOfList(value, type, check, first) : errorsOfValue(value, type, check, check.validation);
}

/**
 * The errors of an array response: one per invalid item, whose property is the index of the item, as class-validator
 * gives them for the items of an array property; or one, with the isArray constraint, when the value is no array.
 */
async function errorsOfList(
  value: unknown,
  type: AnyClass,
  check: ResponseCheck,
  first: number,
): Promise<ValidationError[]> {
  if (!Array.isArray(value)) {
    const constraints = { isArray: 'the result must be an array' };
    return [Object.assign(new ValidationError(), { children: [], constraints })];
  }
  const errorsOf = (item: unknown, options: ValidatorOptions): Promise<ValidationError[]> =>
    errorsOfValue(item, type, check, options);
  return errorsOfItems(value, check.validation, errorsOf, { first });
}

/**
 * The errors of one value against one class. A value that is no object is an error, as for a parameter.
 */
async function errorsOfValue(
  value: unknown,
  type: AnyClass,
  { transform = OWN_NAMES, context }: ResponseCheck,
  options: ValidatorOptions,
): Promise<ValidationError[]> {
  const names = plainNames('output', transform);
  let instance = value;
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    try {
      instance = instanceOf(value, type, names, { context, ...transform, direction: 'output' });
    } catch (error) {
      if (!(error instanceof TransformationError) || error instanceof MaxDepthExceededError) throw error;
      return [errorOfTransformation(error, options.validationError?.value === false ? undefined : value)];
    }
  }
  return clientErrors(await validateInstance(instance, { context, ...names.validation, ...options }), value);
}

/**
 * Makes an instance of a class of what goes out, at every level without the defaults of the classes: a property that
 * did not go out is undefined for the rules, even when a `@Transform()` or a getter would give it a value.
 */
function instanceOf(value: object, type: AnyClass, names: ClassNames, options: ClassTransformOptions): unknown {
  const { createInstance = newInstance } = options;
  const unsent: [instance: object, field: string][] = [];
  // The classes of @ResponseSchema() are those of the responses, which the application instantiates, and which
  // class-transformer creates with no arguments.
  const result = plainToInstance(type as new () => object, value, {
    ...options,
    createInstance: (cls, source) => {
      const instance = createInstance(cls, source);
      const plain = names.of(cls);
      const isUnsent = (property: string): boolean =>
        plain.placeOf(property)?.path.reduce<unknown>(ownValue, source) === undefined;
      // An own accessor without a getter reads as undefined, and leaves alone what the setter of the class stores.
      for (const property of plain.properties.filter(isUnsent)) {
        Reflect.defineProperty(instance, property, { get: undefined, set: () => undefined });
      }
      for (const field of Object.keys(instance).filter(isUnsent)) unsent.push([instance, field]);
      return instance;
    },
  });
  // The whitelist reads the enumerable fields: one without rules keeps its default, which a getter may read. The names
  // of the class come from its fields, so they stay enumerable until the end of the transformation.
  for (const [instance, field] of unsent) Reflect.defineProperty(instance, field, { enumerable: false });
  return result;
}

/**
 * Makes an instance as class-transformer does without the `createInstance` option, which wants a collection empty.
 */
function newInstance(cls: new () => object): object {
  const instance = new cls();
  if (Array.isArray(instance)) instance.length = 0;
  else if (instance instanceof Set || instance instanceof Map) instance.clear();
  return instance;
}
