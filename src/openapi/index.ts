/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

export { OpenAPI } from './decorators/open-api.decorator.js';
export { ResponseSchema } from './decorators/response-schema.decorator.js';
export { routingControllersToSpec } from './generator.js';

export type { DeepPartial } from './interfaces/deep-partial.type.js';
export type {
  OpenApiOptions,
  OpenApiRoute,
  OpenApiSchemaOptions,
  OperationPatch,
  SkippedAction,
} from './interfaces/open-api-options.interface.js';
export type { ResponseSchemaOptions } from './interfaces/response-schema-options.interface.js';
export type {
  CallbackObject,
  ComponentsObject,
  ContactObject,
  EncodingObject,
  ExampleObject,
  Extensions,
  ExternalDocumentationObject,
  HeaderObject,
  HttpMethod,
  InfoObject,
  LicenseObject,
  LinkObject,
  MediaTypeObject,
  OAuthFlowObject,
  OAuthFlowsObject,
  OpenApiDocument,
  OperationObject,
  ParameterLocation,
  ParameterObject,
  PathItemObject,
  ReferenceObject,
  RequestBodyObject,
  ResponseObject,
  ResponsesObject,
  SchemaObject,
  SecurityRequirementObject,
  SecuritySchemeObject,
  ServerObject,
  ServerVariableObject,
  TagObject,
} from './interfaces/open-api-document.interface.js';
