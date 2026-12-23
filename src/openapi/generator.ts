/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import { type ClassTransformOptions, defaultMetadataStorage } from '@kken94/class-transformer';
import type { ValidatorOptions } from '@kken94/class-validator';
import { ParamConfigurationError } from '../error/param-configuration-error.js';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { ParamType } from '../interfaces/param-type.type.js';
import type { RoutingControllersOptions } from '../interfaces/routing-controllers-options.interface.js';
import type { ActionMetadata } from '../metadata/action-metadata.js';
import type { ControllerMetadata } from '../metadata/controller-metadata.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { MetadataBuilder } from '../metadata-builder/metadata-builder.js';
import { findUnknownTypes } from '../metadata-builder/param-checks.js';
import { classList } from '../utils/class-list.util.js';
import { isApplicationClass } from '../utils/design-types.util.js';
import { OWN_NAMES, plainNames } from '../utils/plain-names.util.js';
import { checkActionRoute, normalizeRoutePrefix } from '../utils/route.util.js';
import type {
  HttpMethod,
  OpenApiDocument,
  ParameterLocation,
  PathItemObject,
} from './interfaces/open-api-document.interface.js';
import type {
  OpenApiOptions,
  OpenApiRoute,
  OpenApiSchemaOptions,
  OperationPatch,
} from './interfaces/open-api-options.interface.js';
import type { OperationPlan } from './interfaces/operation-plan.interface.js';
import type { ResponseSchemaEntry } from './interfaces/response-schema-entry.interface.js';
import { OperationWriter } from './operation-writer.js';
import { componentSchemas, type ComponentSchemas, type DirectionOptions } from './utils/component-schemas.util.js';
import { describeValue } from './utils/describe-value.util.js';
import {
  checkOperationIds,
  documentTags,
  HTTP_METHODS,
  mergeComponents,
  ordered,
  orderPathItems,
  pathItemsOf,
} from './utils/document.util.js';
import { mergeValue } from './utils/merge.util.js';
import { pathTemplates, type PathTemplate } from './utils/path-templates.util.js';
import { withProblemDetails } from './utils/problem-details-schemas.util.js';
import { danglingRefs } from './utils/references.util.js';
import { tagOf } from './utils/words.util.js';

/**
 * The version of the documents, unless the document option gives another.
 */
const OPENAPI_VERSION = '3.1.1';

/**
 * Where the parameter decorators that OpenAPI describes as parameters take their values from.
 */
const PARAMETER_LOCATIONS: Partial<Record<ParamType, ParameterLocation>> = {
  query: 'query',
  queries: 'query',
  header: 'header',
  headers: 'header',
  cookie: 'cookie',
  cookies: 'cookie',
};

/**
 * The order of the fields of a document in the specification, which the output follows.
 */
const DOCUMENT_FIELDS = [
  'openapi',
  'info',
  'jsonSchemaDialect',
  'servers',
  'paths',
  'webhooks',
  'components',
  'security',
  'tags',
  'externalDocs',
];

/**
 * Generates the OpenAPI 3.1 document of the routes that a server registers with the given options, the same options
 * that it gives to createExpressServer(), createKoaServer() or their use functions: the listed controllers, their
 * inherited actions, the route prefix and `defaults.paramOptions`.
 *
 * The component schemas are generated with @kken94/class-validator/json-schema, for the classes that the routes
 * use and for those of `schemas.classes`. `@ResponseSchema()` describes the responses, and `@OpenAPI()`, then the
 * `document` option, change the result.
 *
 * It throws a TypeError for what a valid document cannot hold: two actions that answer the same requests, paths that
 * differ only in the names of their parameters, two operations with one operationId, or a reference to a schema that
 * the document does not have. It throws the TypeError of the servers for a route that lacks its leading slash, such as
 * `@Get('list')` or any route of `@Controller('api/users')`, with which no server starts, and their
 * ParamConfigurationError for the parameters whose types are unknown, as without reflect-metadata, which it would
 * describe with empty schemas.
 */
export function routingControllersToSpec(
  routing: RoutingControllersOptions,
  options: OpenApiOptions = {},
): OpenApiDocument {
  checkArguments(routing, options);
  return new DocumentGenerator(routing, options).generate();
}

/**
 * Builds one document: it plans the operations, generates the schemas of the classes they use, then writes the
 * operations and checks the result.
 */
class DocumentGenerator {
  private readonly routing: RoutingControllersOptions;
  private readonly options: OpenApiOptions;
  private readonly plans: OperationPlan[] = [];
  private readonly params: ParamMetadata[] = [];
  private readonly requests = new Map<string, OperationPlan>();

  constructor(routing: RoutingControllersOptions, options: OpenApiOptions) {
    this.routing = routing;
    this.options = options;
  }

  generate(): OpenApiDocument {
    const prefix = normalizeRoutePrefix(this.routing.routePrefix);
    const controllers = new MetadataBuilder(this.routing).buildControllerMetadata(
      classList(this.routing.controllers, 'controllers'),
    );
    for (const controller of controllers) {
      for (const action of controller.actions) this.plan(controller, action, prefix);
    }
    const unknownTypes = findUnknownTypes(this.params);
    if (unknownTypes.length > 0) throw new ParamConfigurationError(unknownTypes);

    const generated = this.generateSchemas();
    const names = plainNames(
      'input',
      this.transformerStorage === undefined ? OWN_NAMES : this.routing.plainToInstanceOptions,
    );
    const writer = new OperationWriter(this.options, generated, names);
    const paths: Record<string, PathItemObject> = {};
    for (const plan of this.plans) {
      (paths[plan.route.path] ??= {})[plan.route.method] = writer.operation(plan);
    }

    const { tags, components, ...given } = this.options.document ?? {};
    const document = mergeValue(
      { openapi: OPENAPI_VERSION, info: { title: '', version: '1.0.0' }, paths },
      given,
    ) as OpenApiDocument;
    // The definitions of the schemas of Standard Schema validators join those of the classes, in the order of names.
    const schemas = Object.fromEntries(
      [...Object.entries(generated.schemas), ...writer.standardSchemas.definitions].sort(([a], [b]) =>
        a < b ? -1 : 1,
      ),
    );
    document.components = mergeComponents({ schemas: withProblemDetails(schemas, paths) }, components);
    const allTags = documentTags(document, tags);
    if (allTags.length > 0) document.tags = allTags;
    orderPathItems(document.paths);

    this.checkPaths(document);
    checkOperationIds(document);
    const dangling = danglingRefs(document);
    if (dangling.length > 0) {
      throw new TypeError(
        `The document references parts that it does not have: ${dangling.join(', ')}. The document has the schema ` +
          'of each class that a route uses, and of those of the schemas.classes option: give the others in the ' +
          'document option, such as in document.components.schemas.',
      );
    }
    return ordered(document, DOCUMENT_FIELDS);
  }

  // -------------------------------------------------------------------------
  // Planning
  // -------------------------------------------------------------------------

  /**
   * Plans the operations of an action, one for each path of its route, or reports why it has none.
   */
  private plan(controller: ControllerMetadata, action: ActionMetadata, prefix: string): void {
    const label = `${controller.target.name}.${action.method}`;
    checkActionRoute(prefix, controller.route, action.route, label);
    const route = documentedRoute(action, prefix, (reason: string): void =>
      this.options.onSkip?.({ controller: controller.target, method: action.method, reason }),
    );
    if (route === undefined) return;
    const templates = templatesOf(route, label);
    const params = documentedParams(action, label);
    this.params.push(...params);
    const classParams = params.filter(
      param => param.type === 'params' && (param.classType !== undefined || param.conversion === 'schema'),
    );
    const entries = [...controller.openApis, ...action.openApis];
    const patches = entries.filter(entry => entry.type === 'open-api').map(entry => entry.value as OperationPatch);
    const method = action.type as HttpMethod;

    let baseId: string | undefined;
    templates.forEach((template, index) => {
      const route: OpenApiRoute = { action, path: template.path === '' ? '/' : template.path, method };
      baseId ??= this.operationIdOf(route, label);
      const plan: OperationPlan = {
        route,
        label,
        tag: tagOf(controller.target.name),
        operationId: index === 0 ? baseId : `${baseId}_${String(index)}`,
        pathParams: template.params.map(templateParam => ({
          ...templateParam,
          param: params.find(param => param.type === 'param' && param.name === templateParam.name),
          classParams,
        })),
        params: params.flatMap(param => {
          const location = PARAMETER_LOCATIONS[param.type];
          return location === undefined ? [] : [{ param, location }];
        }),
        body: params.find(param => param.type === 'body'),
        rawBody: params.find(param => param.type === 'raw-body'),
        bodyParts: params.filter(
          param => param.type === 'body-param' || param.type === 'file' || param.type === 'files',
        ),
        responses: entries
          .filter(entry => entry.type === 'response-schema')
          .map(entry => entry.value as ResponseSchemaEntry),
        patches: this.options.operation === undefined ? patches : [this.options.operation, ...patches],
      };
      this.checkRequests(plan);
      this.plans.push(plan);
    });
  }

  private operationIdOf(route: OpenApiRoute, label: string): string {
    if (this.options.operationId === undefined) return label;
    const operationId = this.options.operationId(route);
    if (typeof operationId !== 'string' || operationId === '') {
      throw new TypeError(
        `The operationId option returned ${describeValue(operationId)} for ${label}: return a string.`,
      );
    }
    return operationId;
  }

  /**
   * Stops two operations that answer the same requests: a request reaches only one of the actions, and the document
   * can describe only one operation per method and path. Paths that differ only in the names of their parameters, or
   * in a trailing slash, which both routers ignore unless they are strict, match the same requests.
   */
  private checkRequests(plan: OperationPlan): void {
    const key = `${plan.route.method} ${hierarchyOf(plan.route.path).replace(/(.)\/$/, '$1')}`;
    const other = this.requests.get(key);
    if (other !== undefined) {
      const method = plan.route.method.toUpperCase();
      throw new TypeError(
        `${other.label} (${method} ${other.route.path}) and ${plan.label} (${method} ${plan.route.path}) answer the ` +
          'same requests, and the document can describe only one of them: change or remove one of the routes.',
      );
    }
    this.requests.set(key, plan);
  }

  /**
   * Stops paths that differ only in the names of their parameters, such as /users/{id} and /users/{userId}, which
   * OpenAPI does not allow even for different methods.
   */
  private checkPaths(document: OpenApiDocument): void {
    const byHierarchy = new Map<string, string>();
    for (const [path] of pathItemsOf(document)) {
      const hierarchy = hierarchyOf(path);
      const other = byHierarchy.get(hierarchy);
      if (other !== undefined) {
        throw new TypeError(
          `The paths ${other} (${this.sourceOf(other)}) and ${path} (${this.sourceOf(path)}) differ only in the ` +
            'names of their parameters, which OpenAPI does not allow: give the parameters the same names.',
        );
      }
      byHierarchy.set(hierarchy, path);
    }
  }

  private sourceOf(path: string): string {
    return this.plans.find(plan => plan.route.path === path)?.label ?? 'the document option';
  }

  // -------------------------------------------------------------------------
  // Schemas
  // -------------------------------------------------------------------------

  /**
   * Generates the schemas of the classes that the planned operations use: the classes of the parameters and the
   * bodies for requests, those of `@ResponseSchema()` for responses.
   */
  private generateSchemas(): ComponentSchemas {
    const { schemas = {} } = this.options;
    const input = new Set<AnyClass>();
    const output = new Set<AnyClass>();
    for (const plan of this.plans) {
      const params = [
        ...plan.pathParams.flatMap(pathParam => [pathParam.param, ...pathParam.classParams]),
        ...plan.params.map(({ param }) => param),
        plan.body,
        ...plan.bodyParts,
      ];
      for (const param of params) {
        if (param?.classType !== undefined) input.add(param.classType);
      }
      for (const response of plan.responses) {
        if (typeof response.type === 'function' && isApplicationClass(response.type)) output.add(response.type);
      }
    }
    for (const target of classList(schemas.classes, 'schemas.classes')) input.add(target);

    const { plainToInstanceOptions, instanceToPlainOptions, validation, responseValidation } = this.routing;
    return componentSchemas(
      this.directionOptions(input, plainToInstanceOptions, validation),
      this.directionOptions(output, instanceToPlainOptions, responseValidation),
      {
        additionalConverters: schemas.additionalConverters,
        inline: schemas.inline,
        schemaNameField: schemas.schemaNameField,
        classTransformerMetadataStorage: this.transformerStorage,
      },
    );
  }

  /**
   * The classes that the server builds or writes, with the options that it gives to class-transformer for them, and
   * those of its validation that choose the rules, unless the `schemas` option has them.
   */
  private directionOptions(
    classes: ReadonlySet<AnyClass>,
    transform: ClassTransformOptions | undefined,
    validation: boolean | ValidatorOptions | undefined,
  ): DirectionOptions {
    const { schemas = {} } = this.options;
    const rules = typeof validation === 'object' ? validation : {};
    return {
      classes: [...classes],
      classTransformerOptions: this.transformerStorage === undefined ? undefined : transform,
      groups: schemas.groups ?? rules.groups,
      always: schemas.always ?? rules.always,
      strictGroups: schemas.strictGroups ?? rules.strictGroups,
      skipMissingProperties: schemas.skipMissingProperties ?? rules.skipMissingProperties,
    };
  }

  /**
   * The metadata storage of class-transformer that the schemas follow: undefined when they describe the classes without
   * class-transformer.
   */
  private get transformerStorage(): Exclude<OpenApiSchemaOptions['classTransformerMetadataStorage'], null> {
    const given = this.options.schemas?.classTransformerMetadataStorage;
    if (given === undefined) return this.routing.classTransformer === false ? undefined : defaultMetadataStorage;
    return given ?? undefined;
  }
}

/**
 * Stops the calls of routing-controllers-openapi, which passed the metadata storage first, and arguments that are not
 * options, with the fix.
 */
function checkArguments(routing: unknown, options: unknown): void {
  if (typeof routing === 'object' && routing !== null && 'filterActionsWithTarget' in routing) {
    throw new TypeError(
      'routingControllersToSpec() takes the options of the server first, not the metadata storage: call ' +
        'routingControllersToSpec(routingOptions, { document }) with the options given to createExpressServer() or ' +
        'createKoaServer(). The document that routing-controllers-openapi took third is the document option.',
    );
  }
  if (!isOptionsObject(routing)) {
    throw new TypeError(
      'routingControllersToSpec() takes the options of the server, such as { controllers: [UsersController] }.',
    );
  }
  if (!isOptionsObject(options)) {
    throw new TypeError('The second argument of routingControllersToSpec() must be an object of options.');
  }
  const { document, schemas, operation, operationId, authorized, onSkip } = options as Record<string, unknown>;
  const checks: [string, unknown, boolean][] = [
    ['document', document, isOptionsObject(document)],
    ['schemas', schemas, isOptionsObject(schemas)],
    ['operation', operation, typeof operation === 'function' || isOptionsObject(operation)],
    ['operationId', operationId, typeof operationId === 'function'],
    ['authorized', authorized, typeof authorized === 'function' || Array.isArray(authorized)],
    ['onSkip', onSkip, typeof onSkip === 'function'],
  ];
  for (const [option, value, valid] of checks) {
    if (value !== undefined && !valid) {
      throw new TypeError(`The ${option} option of routingControllersToSpec() cannot be ${describeValue(value)}.`);
    }
  }
}

function isOptionsObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether the OpenAPI document describes a parameter: the decorators that read a value of the request, except the
 * session and the state, which the server keeps.
 */
function isDocumented(param: ParamMetadata): boolean {
  return (
    PARAMETER_LOCATIONS[param.type] !== undefined ||
    ['param', 'params', 'body', 'body-param', 'raw-body', 'file', 'files'].includes(param.type)
  );
}

/**
 * The route of an action as an OpenAPI path, or undefined once `skip` has been told why the document leaves the
 * action out: it answers every method or one that OpenAPI lacks, or its route is a regular expression.
 */
function documentedRoute(action: ActionMetadata, prefix: string, skip: (reason: string) => void): string | undefined {
  if (!HTTP_METHODS.has(action.type)) {
    skip(
      action.type === 'all'
        ? '@All() answers every HTTP method, and an OpenAPI operation describes one'
        : `the HTTP method ${action.type.toUpperCase()} has no operation in OpenAPI 3.1`,
    );
    return undefined;
  }
  const route = action.fullRouteWithPrefix(prefix);
  if (route instanceof RegExp) {
    skip('its route is a regular expression, which an OpenAPI path cannot express');
    return undefined;
  }
  return route;
}

/**
 * The OpenAPI paths of the route of an action, which the routers read with path-to-regexp 8.
 */
function templatesOf(route: string, label: string): PathTemplate[] {
  try {
    return pathTemplates(route);
  } catch (error) {
    throw new TypeError(
      `The route '${route}' of ${label} is not in the syntax of path-to-regexp 8, which Express 5 and ` +
        "@koa/router read: write an optional part as '{/:id}' and a wildcard as '*path'.",
      { cause: error },
    );
  }
}

/**
 * The parameters of an action that the document describes, each of which names the value it reads.
 */
function documentedParams(action: ActionMetadata, label: string): ParamMetadata[] {
  const params = action.params.filter(param => isDocumented(param));
  for (const param of params) {
    if (param.name === '') {
      throw new TypeError(
        `${param.decorator} of ${label} has an empty name, which OpenAPI cannot describe: give it the name of the ` +
          'value it reads.',
      );
    }
  }
  return params;
}

/**
 * The shape of a path, without the names of its parameters: /users/{id} and /users/{userId} have the same.
 */
function hierarchyOf(path: string): string {
  return path.replace(/\{[^}]*\}/g, '{}');
}
