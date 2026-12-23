/* Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import type { AnyClass } from '../../interfaces/class-constructor.type.js';
import type { ClassOrMethodDecorator } from '../../interfaces/decorator-signatures.interface.js';
import { getMetadataArgsStorage } from '../../metadata-builder/metadata-args-storage.js';
import { getDecoratedClassOrMethod } from '../../utils/decorator.util.js';
import type { ResponseSchemaEntry } from '../interfaces/response-schema-entry.interface.js';
import type { ResponseSchemaOptions } from '../interfaces/response-schema-options.interface.js';

/**
 * The status codes that a Responses Object accepts as keys: a code from 100 to 599, a range such as '4XX', or
 * 'default'.
 */
const STATUS_KEY = /^(?:[1-5](?:\d\d|XX)|default)$/;

/**
 * Describes a response of an action, or on a controller of each of its actions. The type is a class, whose schema
 * the document then holds, a built-in type such as String, described inline, or the name of a schema that the
 * `document` option gives. Several `@ResponseSchema()` of one status and media type describe the response as one of
 * their schemas.
 */
export function ResponseSchema(
  type: AnyClass | BigIntConstructor | string,
  options: ResponseSchemaOptions = {},
): ClassOrMethodDecorator {
  const entry: ResponseSchemaEntry = { type: checkType(type), options: checkOptions(options) };
  return (target: unknown, key?: unknown, descriptor?: unknown): void => {
    getMetadataArgsStorage().openApis.push({
      type: 'response-schema',
      ...getDecoratedClassOrMethod('@ResponseSchema()', target, key, descriptor),
      value: entry,
    });
  };
}

function checkType(type: unknown): AnyClass | BigIntConstructor | string {
  if (typeof type === 'function') return type as AnyClass;
  if (typeof type === 'string' && type !== '') return type;
  throw new TypeError(
    '@ResponseSchema() takes a class, such as UserDto or String, or the name of a schema that the document option ' +
      `gives; it got ${type === '' ? 'an empty name' : typeof type}.`,
  );
}

function checkOptions(options: unknown): ResponseSchemaOptions {
  if (typeof options !== 'object' || options === null) {
    throw new TypeError('The options of @ResponseSchema() must be an object.');
  }
  const { statusCode, contentType, description, isArray } = options as Record<string, unknown>;
  const statusKey = typeof statusCode === 'number' || typeof statusCode === 'string' ? String(statusCode) : '';
  if (statusCode !== undefined && !STATUS_KEY.test(statusKey)) {
    const shown = statusKey === '' ? `of type ${typeof statusCode}` : `'${statusKey}'`;
    throw new TypeError(
      `The statusCode ${shown} of @ResponseSchema() is not a status of OpenAPI: give a code from 100 to 599, a ` +
        "range such as '4XX', or 'default'.",
    );
  }
  if (contentType !== undefined && (typeof contentType !== 'string' || contentType === '')) {
    throw new TypeError('The contentType of @ResponseSchema() must be a media type, such as application/json.');
  }
  if (description !== undefined && typeof description !== 'string') {
    throw new TypeError('The description of @ResponseSchema() must be a string.');
  }
  if (isArray !== undefined && typeof isArray !== 'boolean') {
    throw new TypeError('The isArray option of @ResponseSchema() must be a boolean.');
  }
  return { ...(options as ResponseSchemaOptions) };
}
