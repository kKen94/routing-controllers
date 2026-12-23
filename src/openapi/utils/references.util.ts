/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import type { AnyClass } from '../../interfaces/class-constructor.type.js';
import { cloneData } from './merge.util.js';

/**
 * Where the component schemas of a document are.
 */
const SCHEMAS = '#/components/schemas/';

/**
 * The keywords whose values are data, such as examples, rather than parts of the document: a `$ref` key in them is
 * not a reference.
 */
const DATA_KEYWORDS: ReadonlySet<string> = new Set(['example', 'examples', 'default', 'const', 'enum']);

/**
 * The keywords whose values map names to parts of the document, such as the properties of a schema or the responses
 * of an operation: their keys are names, such as a property called `default` or the default response, not keywords.
 */
const NAME_MAPS: ReadonlySet<string> = new Set([
  'properties',
  'patternProperties',
  'dependentSchemas',
  '$defs',
  'paths',
  'webhooks',
  'responses',
  'schemas',
  'parameters',
  'requestBodies',
  'headers',
  'securitySchemes',
  'links',
  'callbacks',
  'pathItems',
  'content',
  'encoding',
]);

/**
 * The `$ref` of a component schema. The name is escaped as a JSON Pointer, then percent-encoded where a URI needs it,
 * as @kken94/class-validator/json-schema writes the references between schemas.
 */
export function schemaRef(name: string): string {
  return (
    SCHEMAS +
    name
      .replace(/~/g, '~0')
      .replace(/\//g, '~1')
      .replace(/[^\w\-.~!$&'()*+,;=:@/?]/gu, character => encodeURIComponent(character))
  );
}

/**
 * The name of the schema of a class, as @kken94/class-validator/json-schema names it: the static property that the
 * schemaNameField option names, when the class has its own non-empty string there, else the class name.
 */
export function schemaNameOf(target: AnyClass, schemaNameField: string): string {
  const value: unknown = Object.hasOwn(target, schemaNameField) ? Reflect.get(target, schemaNameField) : undefined;
  return typeof value === 'string' && value !== '' ? value : target.name;
}

/**
 * The references of a document to its own parts, JSON Pointers such as `#/components/schemas/UserDto`, that point at
 * nothing in it. References to other documents, and to the anchors of JSON Schema, are left to the tools that read
 * them.
 */
export function danglingRefs(document: object): string[] {
  return [...new Set(refsOf(document).filter(ref => ref.startsWith('#/') && !resolves(document, ref)))];
}

/**
 * The references of a part of a document, such as a schema, as {@link mapRefs} finds them.
 */
export function refsOf(value: unknown): string[] {
  const refs: string[] = [];
  mapRefs(value, ref => {
    refs.push(ref);
    return ref;
  });
  return refs;
}

/**
 * A copy of a part of a document, such as a schema, whose references `map` changes: the string values of the `$ref`
 * keywords, not those of a property named `$ref` nor those in data such as examples.
 */
export function mapRefs(value: unknown, map: (ref: string) => string, keysAreNames = false): unknown {
  if (Array.isArray(value)) return value.map(item => mapRefs(item, map));
  if (typeof value !== 'object' || value === null) return value;
  // Object.fromEntries makes a key such as __proto__, which JSON can hold, a plain key of the copy.
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      if (keysAreNames) return [key, mapRefs(item, map)];
      if (key === '$ref') return [key, typeof item === 'string' ? map(item) : cloneData(item)];
      return [key, DATA_KEYWORDS.has(key) ? cloneData(item) : mapRefs(item, map, NAME_MAPS.has(key))];
    }),
  );
}

/**
 * Whether a JSON Pointer fragment, such as `#/components/schemas/UserDto`, points at a value of the document.
 */
function resolves(document: object, ref: string): boolean {
  let pointer: string;
  try {
    pointer = decodeURIComponent(ref.slice(1));
  } catch {
    return false;
  }
  let current: unknown = document;
  for (const token of pointer.slice(1).split('/')) {
    const key = token.replace(/~1/g, '/').replace(/~0/g, '~');
    if (typeof current !== 'object' || current === null || !Object.hasOwn(current, key)) return false;
    current = (current as Record<string, unknown>)[key];
  }
  return true;
}
