/* Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

// The merge rules of the openapi entry, which `@OpenAPI()`, the operation option and the document option share:
// objects merge key by key, arrays replace, except `parameters`, which merge by `in` and `name`, and the tags of the
// document, which merge by name; a schema replaces instead of merging, because a merged schema can describe values
// that neither schema allows.

type Data = Record<string, unknown>;

/**
 * Whether a value is a plain object, as the JSON of a document holds: not an array, and not an instance of a class.
 */
export function isPlainObject(value: unknown): value is Data {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * A copy of plain data, so that what an option gives never ends up shared between operations: plain objects and
 * arrays are copied at every depth, other values are kept.
 */
export function cloneData<T>(value: T): T {
  if (Array.isArray(value)) return value.map(item => cloneData<unknown>(item)) as T;
  if (!isPlainObject(value)) return value;
  const copy: Data = {};
  for (const [key, item] of Object.entries(value)) setOwn(copy, key, cloneData(item));
  return copy as T;
}

/**
 * Merges a patch into a value. The key under which they sit decides the rules: the value of `schema` replaces, and
 * the arrays of `parameters` merge by `in` and `name`.
 */
export function mergeValue(target: unknown, patch: unknown, key?: string): unknown {
  if (patch === undefined) return target;
  if (key === 'schema') return cloneData(patch);
  if (key === 'parameters' && Array.isArray(target) && Array.isArray(patch)) return mergeParameters(target, patch);
  if (!isPlainObject(target) || !isPlainObject(patch)) return cloneData(patch);
  const merged: Data = { ...target };
  for (const [name, value] of Object.entries(patch)) {
    setOwn(merged, name, mergeValue(Object.hasOwn(target, name) ? target[name] : undefined, value, name));
  }
  return merged;
}

/**
 * Merges parameters by location and name: a patch for a parameter that exists merges into it, and replaces its
 * `schema` or its `content`, which a parameter cannot have together; the other parameters are added at the end.
 */
function mergeParameters(parameters: readonly unknown[], patches: readonly unknown[]): unknown[] {
  const merged = [...parameters];
  for (const patch of patches) {
    const index = isNamedParameter(patch)
      ? merged.findIndex(
          parameter => isNamedParameter(parameter) && parameter.in === patch.in && parameter.name === patch.name,
        )
      : -1;
    if (index === -1) {
      merged.push(cloneData(patch));
      continue;
    }
    const { schema, content } = patch as Data;
    const parameter = mergeValue(merged[index], patch) as Data;
    if (schema !== undefined && content === undefined) delete parameter.content;
    if (content !== undefined && schema === undefined) delete parameter.schema;
    merged[index] = parameter;
  }
  return merged;
}

/**
 * Whether a value is a parameter with a location and a name: a Reference Object, which has neither, is always added.
 */
function isNamedParameter(value: unknown): value is Data & { in: string; name: string } {
  return isPlainObject(value) && typeof value.in === 'string' && typeof value.name === 'string';
}

/**
 * Sets a property as its own, so that a key such as `__proto__`, which JSON can hold, is a plain key of the result.
 */
function setOwn(target: Data, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}
