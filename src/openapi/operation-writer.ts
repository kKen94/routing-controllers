/*! Derived from routing-controllers-openapi 5.0.1, Copyright (c) 2017 Aleksi Pekkala, MIT License: see LICENSE. */

import { STATUS_CODES } from 'node:http';
import { isDeepStrictEqual } from 'node:util';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { ParamType } from '../interfaces/param-type.type.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { getDesignType, isApplicationClass } from '../utils/design-types.util.js';
import { successMediaType } from '../utils/media-type.util.js';
import type { ClassNames } from '../utils/plain-names.util.js';
import { isPlainObject } from '../utils/plain-object.util.js';
import type {
  OperationObject,
  ParameterLocation,
  ParameterObject,
  RequestBodyObject,
  ResponseObject,
  ResponsesObject,
  SchemaObject,
  SecurityRequirementObject,
} from './interfaces/open-api-document.interface.js';
import type { OpenApiOptions } from './interfaces/open-api-options.interface.js';
import type { OperationPlan, PathParamPlan } from './interfaces/operation-plan.interface.js';
import type { ComponentSchemas, SchemaDirection } from './utils/component-schemas.util.js';
import { describeValue } from './utils/describe-value.util.js';
import { ordered } from './utils/document.util.js';
import { cloneData, mergeValue } from './utils/merge.util.js';
import { ERROR_SCHEMA_NAMES, errorResponses } from './utils/problem-details-schemas.util.js';
import { schemaRef } from './utils/references.util.js';
import { StandardJsonSchemas } from './standard-json-schemas.js';
import { summaryOf } from './utils/words.util.js';

/**
 * The media type of the bytes of a file.
 */
const OCTET_STREAM = 'application/octet-stream';

/**
 * The parameter decorators that give one parameter per property of their class.
 */
const PARAMETER_CLASSES: ReadonlySet<ParamType> = new Set<ParamType>(['queries', 'headers', 'cookies', 'params']);

/**
 * The parameters that OpenAPI ignores, for headers that it describes elsewhere: the media types of the content, and the
 * security schemes.
 */
const IGNORED_PARAMETERS: ReadonlySet<string> = new Set([
  'header accept',
  'header content-type',
  'header authorization',
]);

/**
 * The order of the fields of an operation in the specification, which the output follows.
 */
const OPERATION_FIELDS = [
  'tags',
  'summary',
  'description',
  'externalDocs',
  'operationId',
  'parameters',
  'requestBody',
  'responses',
  'callbacks',
  'deprecated',
  'security',
  'servers',
];

/**
 * Writes the operations of the planned actions, with the component schemas of the document.
 */
export class OperationWriter {
  private readonly options: OpenApiOptions;
  private readonly components: ComponentSchemas;
  private readonly names: ClassNames;

  /**
   * The JSON Schemas of the validators of the `schema` option, whose definitions the document adds to its components.
   */
  readonly standardSchemas: StandardJsonSchemas;

  /**
   * @param names - The names of the properties in the schemas of the requests.
   */
  constructor(options: OpenApiOptions, components: ComponentSchemas, names: ClassNames) {
    this.options = options;
    this.components = components;
    this.names = names;
    this.standardSchemas = new StandardJsonSchemas(
      name => Object.hasOwn(components.schemas, name) || ERROR_SCHEMA_NAMES.has(name),
    );
  }

  /**
   * Writes the operation of a plan, then applies the `operation` option and the `@OpenAPI()` decorators to it.
   */
  operation(plan: OperationPlan): OperationObject {
    const { action } = plan.route;
    const parameters = this.parameters(plan);
    const requestBody = this.requestBody(plan);
    const security = this.security(plan);
    let operation: OperationObject = {
      tags: [plan.tag],
      summary: summaryOf(action.method),
      operationId: plan.operationId,
      ...(parameters.length > 0 ? { parameters } : {}),
      ...(requestBody === undefined ? {} : { requestBody }),
      responses: this.responses(plan),
      ...(security === undefined ? {} : { security }),
    };
    for (const patch of plan.patches) {
      if (typeof patch !== 'function') {
        operation = mergeValue(operation, patch) as OperationObject;
        continue;
      }
      const result: unknown = patch(operation, plan.route);
      if (!isPlainObject(result)) {
        throw new TypeError(
          `A function given to @OpenAPI() or to the operation option returned ${describeValue(result)} for ` +
            `${plan.label}: it must return the operation.`,
        );
      }
      operation = result;
    }
    return ordered(operation, OPERATION_FIELDS);
  }

  /**
   * The schema of the values of a type: inline for the types of JavaScript, a reference for a class of the
   * application.
   */
  private typeSchema(type: AnyClass | BigIntConstructor | undefined, direction: SchemaDirection): SchemaObject {
    switch (type) {
      case String:
        return { type: 'string' };
      case Number:
        return { type: 'number' };
      case BigInt:
        // As class-validator describes @IsBigInt(): JSON has no bigint.
        return { type: 'string', pattern: '^[+-]?\\d+$' };
      case Boolean:
        return { type: 'boolean' };
      case Date:
        return { type: 'string', format: 'date-time' };
      case Array:
        return { type: 'array' };
    }
    // Object stands for interfaces, any and unknown too: it describes nothing, as do Buffer, Map and the like.
    return type !== undefined && isApplicationClass(type)
      ? { $ref: schemaRef(this.components.nameOf(type, direction)) }
      : {};
  }

  /**
   * The schema of the value of a parameter, from what the server makes of it.
   */
  private paramSchema(param: ParamMetadata): SchemaObject {
    if (param.schema !== undefined) {
      // A recursive schema is a component named after its parameter, such as UserController.create.body.
      const rootName = `${param.actionMetadata.target.name}.${param.method}.${param.name ?? param.type}`;
      return this.standardSchemas.schemaOf(param.schema, rootName);
    }
    switch (param.conversion) {
      case 'scalar': {
        const item = this.typeSchema(param.targetType, 'input');
        return param.isArray ? { type: 'array', items: item } : item;
      }
      case 'array':
        return { type: 'array' };
      case 'class':
        return this.typeSchema(param.classType, 'input');
      case 'class-array':
        return { type: 'array', items: this.typeSchema(param.classType, 'input') };
      case 'json':
        return param.isArray ? { type: 'array' } : {};
      // A parameter with a schema is described above.
      case 'none':
      case 'schema':
        return {};
    }
  }

  /**
   * The parameters of an operation: those of the path, in the order of the path, then the others in the order of the
   * action's parameters. When two decorators read the same value, the first describes it.
   */
  private parameters(plan: OperationPlan): ParameterObject[] {
    const parameters = new Map<string, ParameterObject>();
    const add = (parameter: ParameterObject): void => {
      // The name of a header is the same in any letter case.
      const key = `${parameter.in} ${parameter.in === 'header' ? parameter.name.toLowerCase() : parameter.name}`;
      if (!IGNORED_PARAMETERS.has(key) && !parameters.has(key)) parameters.set(key, parameter);
    };
    // A route can repeat the name of a parameter, which the path then describes once.
    for (const pathParam of plan.pathParams) add(this.pathParameter(pathParam));
    for (const { param, location } of plan.params) {
      if (PARAMETER_CLASSES.has(param.type)) this.propertyParameters(param, location).forEach(add);
      // A parameter without a name, which JavaScript can declare, reads no value: the document leaves it out.
      else if (param.name !== undefined) add(this.singleParameter(param, location, param.name));
    }
    return [...parameters.values()];
  }

  /**
   * A parameter of the path: described by its `@Param()`, else by a property of the class of a `@Params()`, else as
   * a string, which a segment of a path always is.
   */
  private pathParameter(pathParam: PathParamPlan): ParameterObject {
    const parameter =
      pathParam.param === undefined
        ? (pathParam.classParams
            .flatMap(param => this.propertyParameters(param, 'path'))
            .find(property => property.name === pathParam.name) ??
          parameterObject(pathParam.name, 'path', true, { schema: { type: 'string' } }))
        : this.singleParameter(pathParam.param, 'path', pathParam.name);
    if (!pathParam.wildcard) return parameter;
    const { name, in: location, ...rest } = parameter;
    return { name, in: location, description: 'One or more segments of the path.', ...rest };
  }

  /**
   * The parameter of a decorator that reads one value. The server parses the value of a class, of Object, of an
   * interface and of `parse: true` as JSON: such a parameter is described as JSON content.
   */
  private singleParameter(param: ParamMetadata, location: ParameterLocation, name: string): ParameterObject {
    const schema = this.paramSchema(param);
    const required = location === 'path' || param.required;
    const isJson = ['json', 'class', 'class-array'].includes(param.conversion);
    if (isJson || (param.conversion === 'schema' && param.parse)) {
      return parameterObject(name, location, required, { content: { 'application/json': { schema } } });
    }
    const described: SchemaObject =
      location === 'path' && Object.keys(schema).length === 0 ? { type: 'string' } : schema;
    return parameterObject(name, location, required, { schema: described });
  }

  /**
   * The parameters of a decorator that reads an object of values, such as `@QueryParams()`: one per property of the
   * schema of its class, or of the object schema of its `schema` option. Object, from an interface or `any`, describes
   * no parameter, and neither does a class whose discriminator chooses among others.
   */
  private propertyParameters(param: ParamMetadata, location: ParameterLocation): ParameterObject[] {
    const target = param.classType;
    const schema =
      param.conversion === 'schema'
        ? this.paramSchema(param)
        : target === undefined
          ? undefined
          : this.components.schemas[this.components.nameOf(target, 'input')];
    const parts = schema === undefined ? [] : this.standardSchemas.partsOf(schema);
    // Of a property that several parts have, a value passes all the schemas.
    const properties = new Map<string, unknown[]>();
    for (const [name, property] of parts.flatMap(({ properties: own }) =>
      isPlainObject(own) ? Object.entries(own) : [],
    )) {
      const others = properties.get(name) ?? [];
      if (!others.some(other => isDeepStrictEqual(other, property))) properties.set(name, [...others, property]);
    }
    const required = parts.flatMap(({ required: own }) => (Array.isArray(own) ? (own as unknown[]) : []));
    return [...properties].map(([name, schemas]) =>
      parameterObject(
        name,
        location,
        location === 'path' || required.includes(name),
        this.propertyValue(
          target,
          name,
          location,
          cloneData(schemas.length === 1 ? schemas[0] : { allOf: schemas }) as SchemaObject,
        ),
      ),
    );
  }

  /**
   * How a parameter gives the value of a property of a class. The server converts the string to the type of the
   * property, or parses it as JSON when that is a class or an object that no `@Transform()` makes; a schema receives the
   * strings. A query gives the properties inside a path, as `@Expose({ path: ['page', 'size'] })` has one, as
   * `page[size]`.
   */
  private propertyValue(
    target: AnyClass | undefined,
    name: string,
    location: ParameterLocation,
    schema: SchemaObject,
  ): Omit<ParameterObject, 'name' | 'in' | 'required'> {
    if (target === undefined) return { schema };
    const names = this.names.of(target);
    const property = names.propertyAt([name]);
    const type = property === undefined ? undefined : getDesignType(target.prototype as object, property);
    if (type === undefined && location === 'query' && names.leadsInside([name])) {
      return { style: 'deepObject', explode: true, schema };
    }
    const form = property === undefined ? 'string' : names.stringFormOf(property);
    return form === 'json' ? { content: { 'application/json': { schema } } } : { schema };
  }

  /**
   * The request body: the schema of `@Body()`, with the values of `@BodyParam()`, `@UploadedFile()` and
   * `@UploadedFiles()` as the properties of an object, all of them in a multipart form when files are uploaded. A file
   * is bytes: `contentMediaType` says so in OpenAPI 3.1, which reads a string part as text otherwise, `format: binary`
   * in OpenAPI 3.0 and to the tools that show a file picker, and the encoding of its part in the form. An action that
   * reads the body only as bytes, with `@RawBody()`, takes any media type.
   */
  private requestBody(plan: OperationPlan): RequestBodyObject | undefined {
    const { body, rawBody } = plan;
    if (rawBody !== undefined && !plan.route.action.isBodyParsed) {
      return { content: { '*/*': {} }, required: rawBody.required };
    }
    // A part without a name, which JavaScript can declare, reads no value: the document leaves it out.
    const bodyParts = plan.bodyParts.flatMap(param => (param.name === undefined ? [] : [{ param, name: param.name }]));
    if (body === undefined && bodyParts.length === 0) return undefined;
    const file = (): SchemaObject => ({ type: 'string', format: 'binary', contentMediaType: OCTET_STREAM });
    const properties = bodyParts.map(({ param, name }) => [
      name,
      param.type === 'file'
        ? file()
        : param.type === 'files'
          ? { type: 'array', items: file() }
          : this.paramSchema(param),
    ]);
    const required = bodyParts.filter(({ param }) => param.required).map(({ name }) => name);
    const partsSchema: SchemaObject | undefined =
      bodyParts.length === 0
        ? undefined
        : {
            type: 'object',
            properties: Object.fromEntries(properties) as Record<string, SchemaObject>,
            ...(required.length > 0 ? { required } : {}),
          };
    const bodySchema = body === undefined ? undefined : this.paramSchema(body);
    const schema =
      bodySchema === undefined
        ? partsSchema
        : partsSchema === undefined || Object.keys(bodySchema).length === 0
          ? (partsSchema ?? bodySchema)
          : { allOf: [bodySchema, partsSchema] };
    const fileParts = bodyParts.filter(({ param }) => param.type === 'file' || param.type === 'files');
    const content: RequestBodyObject['content'] =
      fileParts.length === 0
        ? { 'application/json': { schema } }
        : {
            'multipart/form-data': {
              schema,
              encoding: Object.fromEntries(fileParts.map(({ name }) => [name, { contentType: OCTET_STREAM }])),
            },
          };
    const isRequired = [body, rawBody].some(param => param?.required === true) || required.length > 0;
    return { content, required: isRequired };
  }

  /**
   * The responses: those of `@ResponseSchema()`, by status and media type, then the response of the action's own
   * status, from `@HttpCode()`, unless one describes it already. Several schemas for one status and media type become
   * one of them.
   */
  private responses(plan: OperationPlan): ResponsesObject {
    const { action } = plan.route;
    const status = typeof action.successHttpCode === 'number' ? String(action.successHttpCode) : '200';
    const mediaType = successMediaType(action);
    // Maps, whose keys are data: the media types are strings that the application chooses.
    const described = new Map<string, { description: string; content: Map<string, SchemaObject[]> }>();
    for (const { type, options } of plan.responses) {
      const code = String(options.statusCode ?? status);
      const response = described.get(code) ?? {
        description: describeStatus(code),
        content: new Map<string, SchemaObject[]>(),
      };
      described.set(code, response);
      if (options.description !== undefined) response.description = options.description;
      const target = typeof type === 'string' ? { $ref: schemaRef(type) } : this.typeSchema(type, 'output');
      const schema: SchemaObject = options.isArray === true ? { type: 'array', items: target } : target;
      const media = options.contentType ?? mediaType;
      response.content.set(media, [...(response.content.get(media) ?? []), schema]);
    }
    const responses: [string, ResponseObject][] = [...described].map(([code, { description, content }]) => [
      code,
      {
        description,
        content: Object.fromEntries(
          [...content].map(([media, list]) => [media, { schema: list.length === 1 ? list[0] : { oneOf: list } }]),
        ),
      },
    ]);
    if (!described.has(status)) {
      responses.push([
        status,
        {
          description: describeStatus(status),
          // A 204 or a 304 response has no content.
          ...(status === '204' || status === '304' ? {} : { content: { [mediaType]: {} } }),
        },
      ]);
    }
    // The errors, in the format that the default error handler gives them, unless the action describes their range,
    // or describes a default response, which then stands for them.
    const codes = [...described.keys()].map(code => code.toUpperCase());
    if (!codes.includes('DEFAULT')) {
      responses.push(...errorResponses(action.isJsonAction).filter(([range]) => !codes.includes(range)));
    }
    return Object.fromEntries(responses);
  }

  /**
   * The security of an action with `@Authorized()`, from the `authorized` option.
   */
  private security(plan: OperationPlan): SecurityRequirementObject[] | undefined {
    const { authorized } = this.options;
    const { action } = plan.route;
    if (!action.isAuthorizedUsed || authorized === undefined) return undefined;
    const security: unknown =
      typeof authorized === 'function' ? authorized([...action.authorizedRoles], plan.route) : authorized;
    if (!Array.isArray(security)) {
      throw new TypeError(
        `The authorized option returned ${describeValue(security)} for ${plan.label}: return an array of security ` +
          'requirements, such as [{ bearerAuth: [] }].',
      );
    }
    return cloneData(security as SecurityRequirementObject[]);
  }
}

function parameterObject(
  name: string,
  location: ParameterLocation,
  required: boolean,
  value: Omit<ParameterObject, 'name' | 'in' | 'required'>,
): ParameterObject {
  return { name, in: location, required, ...value };
}

/**
 * The description of a response by default: the reason phrase of its status, such as 'OK' or 'Not Found'.
 */
function describeStatus(code: string): string {
  return STATUS_CODES[code] ?? (code === 'default' ? 'Default response' : `Status ${code}`);
}
