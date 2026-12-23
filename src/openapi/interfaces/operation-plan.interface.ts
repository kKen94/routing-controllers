/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import type { ParamMetadata } from '../../metadata/param-metadata.js';
import type { PathTemplateParam } from '../utils/path-templates.util.js';
import type { ParameterLocation } from './open-api-document.interface.js';
import type { OpenApiRoute, OperationPatch } from './open-api-options.interface.js';
import type { ResponseSchemaEntry } from './response-schema-entry.interface.js';

/**
 * A parameter of a path, with the decorators that can describe it.
 */
export interface PathParamPlan extends PathTemplateParam {
  readonly param: ParamMetadata | undefined;
  readonly classParams: readonly ParamMetadata[];
}

/**
 * What an operation is made of, read from the metadata before the component schemas exist.
 */
export interface OperationPlan {
  readonly route: OpenApiRoute;
  readonly label: string;
  readonly tag: string;
  readonly operationId: string;
  readonly pathParams: readonly PathParamPlan[];
  readonly params: readonly { readonly param: ParamMetadata; readonly location: ParameterLocation }[];
  readonly body: ParamMetadata | undefined;
  readonly rawBody: ParamMetadata | undefined;
  readonly bodyParts: readonly ParamMetadata[];
  readonly responses: readonly ResponseSchemaEntry[];
  readonly patches: readonly OperationPatch[];
}
