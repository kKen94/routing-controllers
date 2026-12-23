/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import type { AnyClass } from '../../interfaces/class-constructor.type.js';
import type { ResponseSchemaOptions } from './response-schema-options.interface.js';

/**
 * What `@ResponseSchema()` records: the type of the response and its options, already checked.
 */
export interface ResponseSchemaEntry {
  readonly type: AnyClass | BigIntConstructor | string;
  readonly options: ResponseSchemaOptions;
}
