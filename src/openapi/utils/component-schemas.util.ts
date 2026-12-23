/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import { isDeepStrictEqual } from 'node:util';
import { validationMetadatasToSchemas, type JsonSchemaOptions } from '@kken94/class-validator/json-schema';
import type { AnyClass } from '../../interfaces/class-constructor.type.js';
import type { SchemaObject } from '../interfaces/open-api-document.interface.js';
import { schemaNameOf, schemaRef } from './references.util.js';

/**
 * Which plain object a schema describes: the one a request gives, or the one a response sends.
 */
export type SchemaDirection = 'input' | 'output';

/**
 * The suffix of the response schema of a class whose request schema differs from it. It is alphanumeric, as the
 * model names of API Gateway must be.
 */
const OUTPUT_SUFFIX = 'Output';

/**
 * The component schemas of a document.
 */
export interface ComponentSchemas {
  /** The schemas by name, sorted by name. */
  readonly schemas: Record<string, SchemaObject>;
  /** The name of the schema of a class in requests ('input') or in responses ('output'). */
  nameOf(target: AnyClass, direction: SchemaDirection): string;
}

/**
 * What the schemas of the requests, or those of the responses, describe: their classes, with the options that the
 * server gives to class-transformer and to class-validator for them.
 */
export type DirectionOptions = Required<Pick<JsonSchemaOptions, 'classes'>> &
  Pick<JsonSchemaOptions, 'classTransformerOptions' | 'groups' | 'always' | 'strictGroups' | 'skipMissingProperties'>;

/**
 * Generates the schemas of the classes that requests and responses use, and of the classes they reference, with
 * @kken94/class-validator/json-schema. Requests are described with `direction: 'input'` and responses with
 * `direction: 'output'`, which follow `@Exclude()` and `@Expose()` with `toClassOnly` or `toPlainOnly`, each with the
 * options of its own. A class whose two schemas differ keeps its name for requests, and its response schema gets the
 * Output suffix; a class that references such a class in its response schema then differs too, and is renamed in turn.
 */
export function componentSchemas(
  input: DirectionOptions,
  output: DirectionOptions,
  options: Omit<JsonSchemaOptions, keyof DirectionOptions | 'direction' | 'refPointerPrefix'>,
): ComponentSchemas {
  const field = options.schemaNameField ?? 'name';
  checkNames([...input.classes, ...output.classes], field);
  const generate = (
    ofDirection: DirectionOptions,
    direction: SchemaDirection,
    nameOf: (name: string) => string,
  ): Record<string, SchemaObject> =>
    validationMetadatasToSchemas({
      ...options,
      ...ofDirection,
      direction,
      refPointerPrefix: name => schemaRef(nameOf(name)),
    });

  const inputSchemas = generate(input, 'input', name => name);
  let split = new Set<string>();
  const outputName = (renamed: ReadonlySet<string>) => (name: string) =>
    renamed.has(name) ? `${name}${OUTPUT_SUFFIX}` : name;
  let outputSchemas = generate(output, 'output', outputName(split));
  for (;;) {
    const differing = Object.keys(outputSchemas).filter(
      name =>
        split.has(name) ||
        (Object.hasOwn(inputSchemas, name) && !isDeepStrictEqual(inputSchemas[name], outputSchemas[name])),
    );
    if (differing.length === split.size) break;
    split = new Set(differing);
    outputSchemas = generate(output, 'output', outputName(split));
  }

  return {
    schemas: joinSchemas(inputSchemas, outputSchemas, outputName(split)),
    nameOf: (target, direction) => {
      const name = schemaNameOf(target, field);
      return direction === 'output' ? outputName(split)(name) : name;
    },
  };
}

/**
 * The schemas of the two directions, sorted by name: a response schema that differs from the request schema of its
 * class under its other name.
 */
function joinSchemas(
  inputSchemas: Record<string, SchemaObject>,
  outputSchemas: Record<string, SchemaObject>,
  outputName: (name: string) => string,
): Record<string, SchemaObject> {
  const schemas = new Map(Object.entries(inputSchemas));
  for (const [name, schema] of Object.entries(outputSchemas)) {
    const renamed = outputName(name);
    if (renamed !== name && (Object.hasOwn(inputSchemas, renamed) || Object.hasOwn(outputSchemas, renamed))) {
      throw new TypeError(
        `The response schema of ${name} differs from its request schema, and would be named ${renamed}, which ` +
          'another schema already has: rename one of the classes.',
      );
    }
    if (!schemas.has(renamed)) schemas.set(renamed, schema);
  }
  return Object.fromEntries([...schemas].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/**
 * Stops two classes that a document uses from sharing a schema name: one would replace the other.
 */
function checkNames(classes: readonly AnyClass[], field: string): void {
  const named = new Map<string, AnyClass>();
  for (const target of classes) {
    const name = schemaNameOf(target, field);
    const other = named.get(name);
    if (other !== undefined && other !== target) {
      throw new TypeError(
        `Two classes are named ${name}, and the name of a schema must be unique: rename one of them, or give it a ` +
          'static property with another name and pass that property as the schemas.schemaNameField option.',
      );
    }
    named.set(name, target);
  }
}
