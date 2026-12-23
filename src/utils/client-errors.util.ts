import type { ValidationError } from '@kken94/class-validator';
import { ownValue } from './own-value.util.js';

/**
 * Gives the errors of class-validator, which have the names and the levels of a plain object, its values too, in place
 * of those of the instance made of it: a list instead of the Set, the plain object instead of the nested instance. A
 * value that the plain object does not have, such as the default of a class, stays.
 *
 * @param errors - The errors of one level, which are changed.
 * @param source - The plain value at that level.
 */
export function clientErrors(errors: ValidationError[], source: unknown): ValidationError[] {
  for (const error of errors) {
    // An error without a name is about the object itself.
    const sent = error.property === '' ? source : ownValue(source, error.property);
    clientErrors(error.children ?? [], itemsOf(error.value, sent));
    if (sent !== undefined && Object.hasOwn(error, 'value')) error.value = sent;
  }
  return errors;
}

/**
 * Where the items of a validated value are in the plain one. A Set holds each value once, so in a list that repeats
 * one the positions are those of its distinct values. Undefined when the two cannot be matched, since a transform left
 * items out or merged them.
 */
function itemsOf(validated: unknown, sent: unknown): unknown {
  if (!Array.isArray(sent)) return sent;
  if (Array.isArray(validated)) return validated.length === sent.length ? sent : undefined;
  if (!(validated instanceof Set)) return sent;
  return [sent, [...new Set<unknown>(sent)]].find(list => list.length === validated.size);
}
