/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import { isPlainObject } from '../../utils/plain-object.util.js';
import type { DeepPartial } from '../interfaces/deep-partial.type.js';
import type {
  HttpMethod,
  OpenApiDocument,
  OperationObject,
  PathItemObject,
  SchemaObject,
  TagObject,
} from '../interfaces/open-api-document.interface.js';
import { cloneData, mergeValue } from './merge.util.js';

/**
 * The methods that a Path Item of OpenAPI 3.1 has an operation for, in the order of the specification.
 */
export const HTTP_METHODS: ReadonlySet<string> = new Set<HttpMethod>([
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
]);

/**
 * The order of the fields of a path item in the specification, which the output follows.
 */
const PATH_ITEM_FIELDS = ['$ref', 'summary', 'description', ...HTTP_METHODS, 'servers', 'parameters'];

/**
 * Merges the components of the document option: its schemas replace the generated schemas of the same names, which
 * merging could turn into schemas that neither describes.
 */
export function mergeComponents(
  generated: { schemas: Record<string, SchemaObject> },
  given: DeepPartial<OpenApiDocument>['components'],
): OpenApiDocument['components'] {
  if (given === undefined) return generated;
  const { schemas, ...others } = given;
  const merged = mergeValue(generated, others) as { schemas: Record<string, SchemaObject> };
  merged.schemas = { ...generated.schemas, ...cloneData(schemas as Record<string, SchemaObject> | undefined) };
  return merged;
}

/**
 * The tags of the document: those of the document option, in their order, then each tag that an operation uses and
 * that they lack, in the order of first use.
 */
export function documentTags(document: OpenApiDocument, given: DeepPartial<TagObject>[] | undefined): TagObject[] {
  const tags = cloneData((given ?? []) as TagObject[]);
  for (const [, pathItem] of pathItemsOf(document)) {
    for (const operation of operationsOf(pathItem)) {
      for (const name of operation.operation.tags ?? []) {
        if (!tags.some(tag => tag.name === name)) tags.push({ name });
      }
    }
  }
  return tags;
}

/**
 * Stops two operations from sharing an operationId, which identifies an operation, for example in generated clients.
 */
export function checkOperationIds(document: OpenApiDocument): void {
  const seen = new Map<string, string>();
  for (const [path, pathItem] of pathItemsOf(document)) {
    for (const { method, operation } of operationsOf(pathItem)) {
      if (operation.operationId === undefined) continue;
      const where = `${method.toUpperCase()} ${path}`;
      const other = seen.get(operation.operationId);
      if (other !== undefined) {
        throw new TypeError(
          `The operations ${other} and ${where} have the same operationId '${operation.operationId}', which must be ` +
            'unique: change one of them with @OpenAPI() or with the operationId option.',
        );
      }
      seen.set(operation.operationId, where);
    }
  }
}

/**
 * Writes the fields of each path item in the order of the specification.
 */
export function orderPathItems(paths: unknown): void {
  if (!isPlainObject(paths)) return;
  for (const [path, pathItem] of Object.entries(paths)) {
    // The key is an own property of the paths, which an assignment changes even when it is __proto__.
    if (isPlainObject(pathItem)) paths[path] = ordered(pathItem, PATH_ITEM_FIELDS);
  }
}

/**
 * The path items of a document. The document option can give anything there, which the checks leave as it is.
 */
export function pathItemsOf(document: OpenApiDocument): [string, PathItemObject][] {
  const paths: unknown = document.paths;
  if (!isPlainObject(paths)) return [];
  return Object.entries(paths).filter((entry): entry is [string, PathItemObject] => isPlainObject(entry[1]));
}

function operationsOf(pathItem: PathItemObject): { method: string; operation: OperationObject }[] {
  return Object.entries(pathItem)
    .filter(([key, value]) => HTTP_METHODS.has(key) && isPlainObject(value))
    .map(([method, operation]) => ({ method, operation: operation as OperationObject }));
}

/**
 * The object with its known fields in the order of the specification, then the others, such as `x-` extensions, in
 * their order.
 */
export function ordered<T extends object>(value: T, fields: readonly string[]): T {
  const entries = Object.entries(value);
  const rank = (key: string): number => {
    const index = fields.indexOf(key);
    return index === -1 ? fields.length : index;
  };
  // The sort is stable: the fields that are not known keep their order.
  return Object.fromEntries(entries.sort(([a], [b]) => rank(a) - rank(b))) as T;
}
