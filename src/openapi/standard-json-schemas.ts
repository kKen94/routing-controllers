/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import { isDeepStrictEqual } from 'node:util';
import type { StandardJSONSchemaV1, StandardSchemaV1 } from '../interfaces/standard-schema.type.js';
import { isPlainObject } from '../utils/plain-object.util.js';
import type { SchemaObject } from './interfaces/open-api-document.interface.js';
import { cloneData } from './utils/merge.util.js';
import { mapRefs, refsOf, schemaRef } from './utils/references.util.js';

/**
 * The start of the references of a JSON Schema to its definitions.
 */
const DEFINITIONS = '#/$defs/';

/**
 * The root of a JSON Schema among its definitions, for a schema that refers to itself.
 */
const ROOT: unique symbol = Symbol('root');

type Key = string | typeof ROOT;

/**
 * The JSON Schemas of the Standard Schema validators of the parameters of a document. The schema of a validator is
 * inline, and the definitions of its `$defs` move to the component schemas of the document, where its references
 * then point; so does the schema itself when it refers to its root, as a recursive schema does. A definition keeps
 * its name, written with the characters that the names of components allow, unless the document has another schema
 * of that name, the same schema excepted: the name then gets a number.
 */
export class StandardJsonSchemas {
  /**
   * The definitions that move to the component schemas, by name.
   */
  readonly definitions: Map<string, SchemaObject> = new Map<string, SchemaObject>();

  private readonly described = new Map<StandardSchemaV1, SchemaObject>();
  private readonly isTaken: (name: string) => boolean;

  /**
   * @param isTaken - Whether another schema of the document has a name: that of a class, or of the error bodies.
   */
  constructor(isTaken: (name: string) => boolean) {
    this.isTaken = isTaken;
  }

  /**
   * The schema of the values that a validator accepts, from its Standard JSON Schema converter: `{}` when it has none,
   * and when the converter throws or returns no object, as zod does for a type that JSON Schema cannot express. A
   * schema that refers to its root is a reference to a component schema named `rootName`.
   */
  schemaOf(validator: StandardSchemaV1, rootName: string): SchemaObject {
    let schema = this.described.get(validator);
    if (schema === undefined) {
      schema = this.describe(inputSchemaOf(validator), rootName);
      this.described.set(validator, schema);
    }
    return cloneData(schema);
  }

  /**
   * The schemas that give an object schema its properties: itself, the definition that it refers to and the members of
   * its `allOf`, each with those of its own.
   */
  partsOf(schema: SchemaObject): SchemaObject[] {
    const definitions = new Map([...this.definitions].map(([name, definition]) => [schemaRef(name), definition]));
    const parts = new Set([schema]);
    // The loop goes on with the parts that it adds, and a set holds each of them once: definitions that refer to each
    // other end it.
    for (const { $ref, allOf } of parts) {
      const definition = definitions.get(String($ref));
      if (definition !== undefined) parts.add(definition);
      if (Array.isArray(allOf)) for (const member of allOf.filter(isPlainObject)) parts.add(member);
    }
    return [...parts];
  }

  private describe(json: Record<string, unknown> | undefined, rootName: string): SchemaObject {
    if (json === undefined) return {};
    // The definitions move to the components, and the dialect is that of the document.
    const { $defs, ...root } = json;
    delete root.$schema;
    const schemas = new Map<Key, unknown>(isPlainObject($defs) ? Object.entries($defs) : []);
    const refersToRoot = [root, ...schemas.values()]
      .flatMap(refsOf)
      .some(ref => ref === '#' || (ref.startsWith('#/') && !ref.startsWith(DEFINITIONS)));
    if (refersToRoot) schemas.set(ROOT, root);
    const names = this.name(schemas, rootName);
    const rewrite = (schema: unknown): SchemaObject => mapRefs(schema, ref => moved(ref, names)) as SchemaObject;
    for (const [key, name] of names) this.definitions.set(name, rewrite(schemas.get(key)));
    const rootRef = names.get(ROOT);
    return rootRef === undefined ? rewrite(root) : { $ref: schemaRef(rootRef) };
  }

  /**
   * The names of the definitions of one validator in the components. A name that a definition of another validator
   * has is kept when the two are the same once their references are rewritten, which the references of the others
   * decide: a definition that differs gets a name of its own, and the others are compared again.
   */
  private name(schemas: ReadonlyMap<Key, unknown>, rootName: string): Map<Key, string> {
    const names = new Map<Key, string>();
    const shared = new Set<Key>();
    const baseOf = (key: Key): string => componentName(key === ROOT ? rootName : key);
    const fresh = (key: Key): string => {
      let name = baseOf(key);
      for (let number = 2; this.isTaken(name) || this.definitions.has(name) || [...names.values()].includes(name);) {
        name = `${baseOf(key)}${String(number++)}`;
      }
      return name;
    };
    for (const key of schemas.keys()) {
      const base = baseOf(key);
      const isShared = this.definitions.has(base) && ![...names.values()].includes(base);
      names.set(key, isShared ? base : fresh(key));
      if (isShared) shared.add(key);
    }
    for (let changed = true; changed;) {
      changed = false;
      for (const [key, name] of names) {
        const schema = mapRefs(schemas.get(key), ref => moved(ref, names));
        if (!shared.has(key) || isDeepStrictEqual(schema, this.definitions.get(name))) continue;
        shared.delete(key);
        names.set(key, fresh(key));
        changed = true;
      }
    }
    return names;
  }
}

/**
 * The JSON Schema 2020-12, the dialect of OpenAPI 3.1, of the values that a validator accepts, from its Standard
 * JSON Schema converter.
 */
function inputSchemaOf(validator: StandardSchemaV1): Record<string, unknown> | undefined {
  const { jsonSchema } = validator['~standard'] as Partial<StandardJSONSchemaV1.Props>;
  if (typeof jsonSchema?.input !== 'function') return undefined;
  try {
    const schema: unknown = jsonSchema.input({ target: 'draft-2020-12' });
    return isPlainObject(schema) ? schema : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A reference of a JSON Schema once its definitions, and its root when it refers to it, are component schemas:
 * `#/$defs/Address` becomes `#/components/schemas/Address`, `#` the component of the root.
 */
function moved(ref: string, names: ReadonlyMap<Key, string>): string {
  if (ref.startsWith(DEFINITIONS)) {
    // A split gives one string at least.
    const [token, ...rest] = ref.slice(DEFINITIONS.length).split('/') as [string, ...string[]];
    const name = names.get(pointerToken(token));
    return name === undefined ? ref : [schemaRef(name), ...rest].join('/');
  }
  const root = names.get(ROOT);
  return root !== undefined && (ref === '#' || ref.startsWith('#/')) ? schemaRef(root) + ref.slice(1) : ref;
}

/**
 * A token of a JSON Pointer in a URI fragment, decoded: `Tree%20Node~1x` is `Tree Node/x`.
 */
function pointerToken(token: string): string {
  let decoded = token;
  try {
    decoded = decodeURIComponent(token);
  } catch {
    // A token that is not percent-encoded is read as it is.
  }
  return decoded.replace(/~1/g, '/').replace(/~0/g, '~');
}

/**
 * A name for the components, which OpenAPI allows to hold letters, digits, `.`, `-` and `_` only.
 */
function componentName(name: string): string {
  return name.replace(/[^\w.-]/g, '_') || 'Schema';
}
