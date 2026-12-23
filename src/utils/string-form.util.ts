import type { ValidationMetadata } from '@kken94/class-validator';
import type { AnyClass } from '../interfaces/class-constructor.type.js';

/**
 * What the server makes of the string that a request gives to a property of a class: a list of one, what the string
 * holds as JSON, a value of the declared type, or the string as it is.
 */
export type StringForm = 'list' | 'json' | 'number' | 'bigint' | 'boolean' | 'date' | 'string';

const FORMS: ReadonlyMap<unknown, StringForm> = new Map<unknown, StringForm>([
  [Array, 'list'],
  [Set, 'list'],
  [Number, 'number'],
  [BigInt, 'bigint'],
  [Boolean, 'boolean'],
  [Date, 'date'],
  [String, 'string'],
  [undefined, 'string'],
]);

/**
 * Decides what the server makes of the string of a property, which the OpenAPI document says too.
 *
 * @param type - The declared type of the property; undefined when none was recorded.
 * @param rules - The rules of the property.
 * @param isMade - Whether a function of `@Transform()` makes the value, and not the class of a `@Type()`.
 */
export function stringFormOf(
  type: AnyClass | undefined,
  rules: readonly ValidationMetadata[],
  isMade: boolean,
): StringForm {
  // A rule about the items is one about a list, or about the entries of a Map, whose string is JSON.
  if (type !== Map && rules.some(({ name, each }) => each === true || name === 'isArray')) return 'list';
  // The rule of a union, such as `string | string[]`, takes the string as it is.
  if (type === Object && rules.some(({ name }) => name === 'anyOf')) return 'string';
  // Any other type is an object or a class, of which class-transformer builds the instance from JSON, unless a function
  // does it from the text, such as that of an ObjectId.
  return FORMS.get(type) ?? (isMade ? 'string' : 'json');
}
