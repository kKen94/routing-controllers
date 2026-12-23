/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import type { ClassOrMethodDecorator } from '../../interfaces/decorator-signatures.interface.js';
import { getMetadataArgsStorage } from '../../metadata-builder/metadata-args-storage.js';
import { getDecoratedClassOrMethod } from '../../utils/decorator.util.js';
import type { OperationPatch } from '../interfaces/open-api-options.interface.js';

/**
 * Changes the OpenAPI operation of an action, or on a controller of each of its actions. An object is merged into
 * the operation: objects key by key, arrays replaced, except `parameters`, which merge by `in` and `name`, and a
 * `schema`, which replaces. A function receives the operation and its route, and returns the new operation.
 *
 * The decorators of the controller apply before those of the method, each in the order they are written, and all of
 * them after `@ResponseSchema()`.
 */
export function OpenAPI(patch: OperationPatch): ClassOrMethodDecorator {
  const given: unknown = patch;
  if (typeof given !== 'function' && (typeof given !== 'object' || given === null || Array.isArray(given))) {
    throw new TypeError('@OpenAPI() takes an operation object, or a function that returns the operation.');
  }
  return (target: unknown, key?: unknown, descriptor?: unknown): void => {
    getMetadataArgsStorage().openApis.push({
      type: 'open-api',
      ...getDecoratedClassOrMethod('@OpenAPI()', target, key, descriptor),
      value: patch,
    });
  };
}
