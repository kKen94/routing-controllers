import { defaultMetadataStorage } from '@kken94/class-transformer';
import type { ValidationMetadata } from '@kken94/class-validator';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import { convertString, parseJson } from '../utils/convert-string.util.js';
import { getDesignType } from '../utils/design-types.util.js';
import { ownValue } from '../utils/own-value.util.js';
import type { PlainNames } from '../utils/plain-names.util.js';
import { isPlainObject, mapValues } from '../utils/plain-object.util.js';
import { stringFormOf } from '../utils/string-form.util.js';

/**
 * The class of the instance that class-transformer makes of an object: when a discriminator chooses it, the one that the
 * object names, else the fallback.
 */
export function builtClassOf(cls: AnyClass, source: object): AnyClass {
  const discriminator = defaultMetadataStorage.findDiscriminator(cls);
  if (discriminator === undefined) return cls;
  const name = ownValue(source, discriminator.property);
  return discriminator.subTypes.find(subtype => subtype.name === name)?.value ?? discriminator.fallback ?? cls;
}

/**
 * A copy of an object of strings, such as the query string, for the instance of a class: each string is converted to
 * the declared type of the property at its place, which has the name that the client uses. The strings of an object
 * made by a query parser are converted where the place of a property is inside it; the object of a property with a
 * declared class is left to class-transformer, and a key of no property as it is.
 *
 * @param names - The names of the class in what the client sends.
 * @param fromQuery - Whether the strings are those of a query string.
 */
export function convertStrings(
  source: object,
  cls: AnyClass,
  names: PlainNames,
  fromQuery: boolean,
): Record<string, unknown> {
  const convertAt = (path: readonly string[], value: unknown): unknown => {
    const property = names.propertyAt(path);
    const type = property === undefined ? undefined : getDesignType(cls.prototype as object, property);
    if (typeof value === 'string') {
      return property === undefined
        ? value
        : convertTo(type, names.rulesOf(property), value, path.join('.'), fromQuery);
    }
    if (type !== undefined || !names.leadsInside(path) || !isPlainObject(value)) return value;
    return mapValues(value, (key, item) => convertAt([...path, key], item));
  };
  const placed = fromQuery ? placeQueryKeys(source, names) : source;
  return mapValues(placed, (key, value) => convertAt([key], value));
}

/**
 * A copy of the body of a form, which cannot tell one value from a list: a string becomes a list of one where the
 * class expects a list. The other strings are left to class-transformer, and so are the objects of the form.
 *
 * @param names - The names of the class in what the client sends.
 */
export function listFormValues(source: object, cls: AnyClass, names: PlainNames): Record<string, unknown> {
  return mapValues(source, (key, value) => {
    const property = typeof value === 'string' ? names.propertyAt([key]) : undefined;
    if (property === undefined) return value;
    const form = stringFormOf(getDesignType(cls.prototype as object, property), names.rulesOf(property));
    return form === 'list' ? [value] : value;
  });
}

/**
 * Converts the string of a property to its declared type.
 */
function convertTo(
  type: AnyClass | undefined,
  rules: readonly ValidationMetadata[],
  value: string,
  label: string,
  fromQuery: boolean,
): unknown {
  const form = stringFormOf(type, rules);
  if (form === 'list') return [value];
  return form === 'json' ? parseJson(value, label) : convertString(value, form, label, fromQuery);
}

/**
 * Puts the keys of a query written as `page[size]` at the place that they name, when a property of the class has it:
 * the simple parsers of both frameworks give such a key as it is. Any other key stays as it came, and so does one whose
 * place something else holds, such as `page=1`.
 */
function placeQueryKeys(query: object, names: PlainNames): Record<string, unknown> {
  const placed = Object.create(null) as Record<string, unknown>;
  const nested: [key: string, path: string[], value: unknown][] = [];
  for (const [key, value] of Object.entries(query)) {
    const path = pathOf(key);
    if (names.propertyAt(path) === undefined) placed[key] = value;
    else nested.push([key, path, value]);
  }
  // Only the objects made here are written: those of a query parser belong to the request.
  const made = new Set<unknown>();
  for (const [key, path, value] of nested) if (!putAt(placed, path, value, made)) placed[key] = value;
  return placed;
}

/**
 * The keys that a key of a query names: `['page', 'size']` for `page[size]`, and none for any other.
 */
function pathOf(key: string): string[] {
  return /^[^[\]]+(?:\[[^[\]]+\])+$/.test(key) ? key.slice(0, -1).split(/\]?\[/) : [];
}

/**
 * Writes a value at a path; false when something else is in the way.
 */
function putAt(target: Record<string, unknown>, path: readonly string[], value: unknown, made: Set<unknown>): boolean {
  let level = target;
  for (const [index, key] of path.entries()) {
    const isLast = index === path.length - 1;
    if (!(key in level)) {
      level[key] = isLast ? value : Object.create(null);
      if (!isLast) made.add(level[key]);
    } else if (isLast || !made.has(level[key])) {
      return false;
    }
    level = level[key] as Record<string, unknown>;
  }
  return true;
}
