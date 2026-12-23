/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import type { ClassTransformerMetadataStorage, JsonSchemaOptions } from '@kken94/class-validator/json-schema';
import type { AnyClass } from '../../interfaces/class-constructor.type.js';
import type { ActionMetadata } from '../../metadata/action-metadata.js';
import type { DeepPartial } from './deep-partial.type.js';
import type {
  HttpMethod,
  OpenApiDocument,
  OperationObject,
  SecurityRequirementObject,
} from './open-api-document.interface.js';

/**
 * The route of an operation, which function patches, the `operationId` option and the `authorized` option receive.
 */
export interface OpenApiRoute {
  /**
   * The action as the server registers it.
   */
  readonly action: ActionMetadata;

  /**
   * The path of the operation, such as '/users/{id}'.
   */
  readonly path: string;

  /**
   * The HTTP method of the operation, in lowercase.
   */
  readonly method: HttpMethod;
}

/**
 * What `@OpenAPI()` and the `operation` option apply to an operation: an object merged into it, or a function that
 * receives the operation and its route and returns the new operation.
 */
export type OperationPatch = OperationObject | ((operation: OperationObject, route: OpenApiRoute) => OperationObject);

/**
 * An action that the document leaves out, which the `onSkip` option receives.
 */
export interface SkippedAction {
  /**
   * The controller class.
   */
  readonly controller: AnyClass;

  /**
   * The method of the action.
   */
  readonly method: string;

  /**
   * Why OpenAPI cannot describe the action.
   */
  readonly reason: string;
}

/**
 * Options of the component schemas, which @kken94/class-validator/json-schema generates. The `groups`, `always`,
 * `strictGroups` and `skipMissingProperties` given here are those of every schema. Without them the requests follow the
 * `validation` option of the server, and the responses its `responseValidation`.
 */
export interface OpenApiSchemaOptions extends Pick<
  JsonSchemaOptions,
  'additionalConverters' | 'groups' | 'always' | 'strictGroups' | 'skipMissingProperties' | 'inline' | 'schemaNameField'
> {
  /**
   * Classes to describe besides those the routes reference, such as the types of a client.
   */
  classes?: readonly AnyClass[];

  /**
   * The metadata storage of class-transformer, which gives the classes of nested values and follows `@Exclude()` and
   * `@Expose()`, with the `plainToInstanceOptions` of the server for the requests and its `instanceToPlainOptions` for
   * the responses. The `defaultMetadataStorage` of @kken94/class-transformer by default, unless the `classTransformer`
   * option of the server is false; null turns it off, with those options.
   */
  classTransformerMetadataStorage?: ClassTransformerMetadataStorage | null;
}

/**
 * Options of `routingControllersToSpec()`.
 */
export interface OpenApiOptions {
  /**
   * Merged over the generated document with the rules of `@OpenAPI()`: info, servers, paths, components, security,
   * tags and `x-` fields. Its `components.schemas` replace the generated schemas of the same name.
   */
  document?: DeepPartial<OpenApiDocument>;

  /**
   * Options of the component schemas.
   */
  schemas?: OpenApiSchemaOptions;

  /**
   * Applied to every operation, before the `@OpenAPI()` of the controller and of the method.
   */
  operation?: OperationPatch;

  /**
   * The operationId of an operation: `${Controller.name}.${method}` by default. When the optional parts of a route
   * give it several paths, the second and those after it get `_1`, `_2` and so on.
   */
  operationId?: (route: OpenApiRoute) => string;

  /**
   * The security of the actions with `@Authorized()`, on the controller or on the method: the requirements, or a
   * function of the roles that gives them. Nothing by default.
   */
  authorized?:
    | readonly SecurityRequirementObject[]
    | ((roles: readonly string[], route: OpenApiRoute) => SecurityRequirementObject[]);

  /**
   * Called for each action that the document leaves out: a regular expression route, `@All()`, or a method outside
   * the eight of OpenAPI 3.1.
   */
  onSkip?: (skipped: SkippedAction) => void;
}
