import type { IncomingHttpHeaders } from 'node:http';
import { MaxDepthExceededError, plainToInstance, TransformationError } from '@kken94/class-transformer';
import { ValidationDepthExceededError, type ValidationError, type ValidatorOptions } from '@kken94/class-validator';
import type { Action } from '../interfaces/action.interface.js';
import type { ParamType } from '../interfaces/param-type.type.js';
import type { BaseDriver } from './base-driver.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { ParamRequiredError } from '../error/param-required-error.js';
import { ParamValidationError } from '../error/param-validation-error.js';
import { AuthorizationRequiredError } from '../error/authorization-required-error.js';
import { CurrentUserCheckerNotDefinedError } from '../error/current-user-checker-not-defined-error.js';
import { ParamDepthExceededError } from '../error/param-depth-exceeded-error.js';
import { ParamNormalizationError } from '../error/param-normalization-error.js';
import { ParamSchemaError } from '../error/param-schema-error.js';
import type { StandardSchemaV1 } from '../interfaces/standard-schema.type.js';
import { clientErrors } from '../utils/client-errors.util.js';
import { convertString, parseJson } from '../utils/convert-string.util.js';
import { bareMediaType } from '../utils/media-type.util.js';
import { namesOfParam } from '../utils/plain-names.util.js';
import { isPlainObject } from '../utils/plain-object.util.js';
import { isStoredValue } from '../utils/stored-values.util.js';
import { isStringMap } from '../utils/string-maps.util.js';
import { errorOfTransformation } from '../utils/transformation-error.util.js';
import { validateInstance } from '../utils/validate-instance.util.js';
import { errorsOfItems } from './list-errors.js';
import { builtClassOf, convertStrings, listFormValues } from './named-strings.js';

/**
 * The parameter types whose value the client chose, which a String, Number, BigInt, Boolean or Date parameter must not
 * receive as a list or an object.
 */
const CLIENT_VALUE_TYPES: ReadonlySet<ParamType> = new Set<ParamType>([
  'body',
  'body-param',
  'query',
  'param',
  'header',
  'cookie',
]);

/**
 * The parameter types whose lists the parsers make of strings only, such as a repeated query parameter: an object or a
 * list among their items, such as `ids[0][$ne]=x` of the extended query parser, is no item of an untyped array.
 */
const STRING_LIST_TYPES: ReadonlySet<ParamType> = new Set<ParamType>(['query', 'param', 'header', 'cookie']);

/**
 * The parameter types that read the query string, where a name without a value, such as `?debug`, is a flag: the empty
 * string of a boolean is true there, and no boolean anywhere else.
 */
const QUERY_TYPES: ReadonlySet<ParamType> = new Set<ParamType>(['query', 'queries']);

/**
 * The media types of the forms, whose bodies cannot tell one value from a list.
 */
const FORM_MEDIA_TYPES: ReadonlySet<string> = new Set(['application/x-www-form-urlencoded', 'multipart/form-data']);

/**
 * How the errors about a parameter name it: its name, else its decorator.
 */
function labelOf(param: ParamMetadata): string {
  return param.name ?? param.decorator;
}

/**
 * What stands for a missing body: an empty list, text or object, by the type of the parameter, so that the validation
 * of a class is never skipped. A type without an empty value, such as a number, receives none.
 */
function emptyBody({ conversion, isArray, targetType }: ParamMetadata): unknown {
  if (isArray) return [];
  if (conversion === 'scalar') return targetType === String ? '' : undefined;
  return conversion === 'none' ? undefined : {};
}

/**
 * Parses a string that the client sent as JSON. Any other value is kept, and so is a string that the server stored.
 */
function parseText(value: unknown, param: ParamMetadata): unknown {
  return isStoredValue(param.type) ? value : parseJson(value, labelOf(param));
}

/**
 * An instance made of a plain value, with the errors of its validation: those of what the client sent.
 */
interface BuiltValue {
  readonly instance: unknown;
  readonly errors: ValidationError[];
}

/**
 * Handles action parameter.
 */
export class ActionParameterHandler<T extends BaseDriver> {
  private driver: T;

  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  constructor(driver: T) {
    this.driver = driver;
  }

  // -------------------------------------------------------------------------
  // Public Methods
  // -------------------------------------------------------------------------

  /**
   * Handles action parameter. Every failure, the driver's included, rejects the promise, so that the error handler of
   * the action receives it.
   */
  async handle(action: Action, param: ParamMetadata): Promise<unknown> {
    if (param.type === 'request') return action.request;

    if (param.type === 'response') return action.response;

    if (param.type === 'context') return action.context;

    let value: unknown = this.driver.getParamFromRequest(action, param);

    // The value of a custom decorator, which may be a promise.
    if (param.transform) value = await param.transform(action, param.readsBody ? (value ?? {}) : value);

    if (param.type === 'current-user') {
      if (!this.driver.currentUserChecker) throw new CurrentUserCheckerNotDefinedError();
      value = await this.driver.currentUserChecker(action);
    }

    // The value is checked as the request gives it: a converted value, such as an instance whose fields have
    // defaults, would hide that the request had none.
    if (param.required) this.checkRequired(value, param);
    // A missing body is an empty one from here on.
    if (param.type === 'body') value ??= emptyBody(param);
    if (param.type === 'raw-body') value ??= Buffer.alloc(0);

    // A schema runs on a missing value too, so that its defaults apply.
    if (param.schema !== undefined) return this.validateSchema(value, param.schema, param);
    if (value === null || value === undefined) return value;
    return this.normalizeParamValue(value, param, action);
  }

  // -------------------------------------------------------------------------
  // Protected Methods
  // -------------------------------------------------------------------------

  /**
   * Throws when a required parameter is missing.
   */
  protected checkRequired(value: unknown, param: ParamMetadata): void {
    if (param.type === 'current-user') {
      if (!value) throw new AuthorizationRequiredError();
      return;
    }
    const isValueEmpty = value === null || value === undefined || value === '';
    const isEmptyCollection =
      isStringMap(param.type) && typeof value === 'object' && value !== null && Object.keys(value).length === 0;
    // a multipart request that carries other fields but no file arrives as an empty array, not as undefined
    const isEmptyFileList = param.type === 'files' && Array.isArray(value) && value.length === 0;
    if (isValueEmpty || isEmptyCollection || isEmptyFileList) throw new ParamRequiredError(param);
  }

  /**
   * Converts the value to the type of the parameter, and builds and validates its class instances.
   */
  protected async normalizeParamValue(value: unknown, param: ParamMetadata, action: Action): Promise<unknown> {
    switch (param.conversion) {
      case 'scalar':
        return this.normalizeScalarValue(value, param);

      case 'array':
        return this.normalizeArrayValue(value, param);

      case 'json':
        return param.isArray ? this.itemsOf(value, param) : parseText(value, param);

      case 'class':
        return this.buildInstance(this.prepareObjectValue(value, param, action), param, action);

      case 'class-array':
        return this.buildInstances(this.itemsOf(value, param), param, action);

      // handle() gives the value of a parameter with a schema to the validator of the schema.
      case 'none':
      case 'schema':
        return value;
    }
  }

  /**
   * The items of a list of objects: a string is parsed as JSON, and so is each string of a repeated query parameter. A
   * single item, such as one query value, is a list of one.
   */
  protected itemsOf(value: unknown, param: ParamMetadata): unknown[] {
    const parsed: unknown =
      param.type === 'query' && Array.isArray(value)
        ? value.map((item: unknown) => parseText(item, param))
        : parseText(value, param);
    return Array.isArray(parsed) ? parsed : [parsed];
  }

  /**
   * The output of the Standard Schema validator of a parameter for its value, which `parse: true` parses as JSON
   * first. A rejected value is a ParamSchemaError; a validator that throws rejects, as a server error.
   */
  protected async validateSchema(value: unknown, schema: StandardSchemaV1, param: ParamMetadata): Promise<unknown> {
    const input = param.parse ? parseJson(value, labelOf(param)) : value;
    // The validator answers at once, or with a promise.
    const result = await schema['~standard'].validate(input);
    if (result.issues !== undefined) throw new ParamSchemaError(param, result.issues);
    return result.value;
  }

  /**
   * Converts the value of an untyped array parameter: a single value, such as a string of the query, a number of a JSON
   * body or an object that the server stored, is a list of one. An object of the client, such as `tags[a]=1` of the
   * extended query parser, is no list; nor is a list from the query, the route, a header or a cookie with an object
   * among its items. The items of a list from a JSON body keep their JSON types: the `type` option or a class checks
   * them.
   */
  protected normalizeArrayValue(value: unknown, param: ParamMetadata): unknown {
    const isObject = CLIENT_VALUE_TYPES.has(param.type) && isPlainStructure(value) && !Array.isArray(value);
    const hasObjectItem = STRING_LIST_TYPES.has(param.type) && Array.isArray(value) && value.some(isPlainStructure);
    if (isObject || hasObjectItem) throw new ParamNormalizationError(labelOf(param), param.targetName);
    return Array.isArray(value) ? value : [value];
  }

  /**
   * Converts a value of a String, Number, BigInt, Boolean or Date parameter: a string, or each string of an array. Only
   * a parameter declared as a list, with `isArray` or an array type, takes a list from the client: for any other, a
   * repeated query parameter would slip a list past checks such as `limit > 100`. Such a parameter receives a single
   * value, such as a string of the query or a number of a JSON body, as a list of one.
   */
  protected normalizeScalarValue(value: unknown, param: ParamMetadata): unknown {
    if (Array.isArray(value)) {
      if (CLIENT_VALUE_TYPES.has(param.type) && !param.isArray) {
        throw new ParamNormalizationError(labelOf(param), param.targetName);
      }
      return value.map((item: unknown) => this.normalizeOneScalar(item, param));
    }
    const normalizedValue = this.normalizeOneScalar(value, param);
    return param.isArray ? [normalizedValue] : normalizedValue;
  }

  /**
   * Converts one value to a String, Number, BigInt, Boolean or Date. A string is converted, a number gives a Date, and
   * a safe integer a bigint: the digits of a larger one were lost before it came. Any other value that the client sent
   * must already have the declared type: a JSON body keeps the types of its values, and `123` is no string, `1` no
   * boolean, and a list or an object, such as `{"$ne": null}`, none of these types. The values of the server, such as
   * those of the session, are kept as they are.
   */
  protected normalizeOneScalar(value: unknown, param: ParamMetadata): unknown {
    const parameterName = labelOf(param);
    const parameterType = param.targetName;
    if (typeof value === 'string') {
      return convertString(value, parameterType, parameterName, QUERY_TYPES.has(param.type));
    }
    // A JSON number for a Date, which class-transformer used to build.
    if (parameterType === 'date' && typeof value === 'number') {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) throw new ParamNormalizationError(parameterName, parameterType);
      return date;
    }
    if (parameterType === 'bigint' && Number.isSafeInteger(value)) return BigInt(value as number);
    if (CLIENT_VALUE_TYPES.has(param.type) && !hasScalarType(value, parameterType)) {
      throw new ParamNormalizationError(parameterName, parameterType);
    }
    return value;
  }

  /**
   * The value of a class parameter before its instance is built: parsed when it is a string. The strings of a query, of
   * headers, cookies and route parameters are converted by the properties of the class, and the single values of a form
   * become lists where the class expects one, both in a copy: the request keeps its own objects.
   */
  protected prepareObjectValue(value: unknown, param: ParamMetadata, action: Action): unknown {
    const parsed = parseText(value, param);
    if (param.classType === undefined || typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return parsed;
    }
    const isMap = isStringMap(param.type);
    if (!isMap && !(param.type === 'body' && isPlainObject(parsed) && isForm(action))) return parsed;
    const cls = builtClassOf(param.classType, parsed);
    const names = namesOfParam(param).of(cls);
    return isMap ? convertStrings(parsed, cls, names, QUERY_TYPES.has(param.type)) : listFormValues(parsed, names);
  }

  /**
   * Builds the instance of a class parameter and validates it.
   */
  protected async buildInstance(value: unknown, param: ParamMetadata, action: Action): Promise<unknown> {
    const { instance, errors } = await this.buildValue(value, param, action, param.validatorOptions ?? {});
    if (errors.length > 0) throw new ParamValidationError(param, errors);
    return param.buildsInstance ? instance : value;
  }

  /**
   * Builds and validates the instances of an array parameter, one after the other, until enough values failed.
   */
  protected async buildInstances(items: unknown[], param: ParamMetadata, action: Action): Promise<unknown[]> {
    const instances: unknown[] = [];
    const errors = await errorsOfItems(
      items,
      param.validatorOptions ?? { validationError: { value: param.showsValue } },
      async (item, options) => {
        const built = await this.buildValue(item, param, action, options);
        instances.push(built.instance);
        return built.errors;
      },
      { target: instances },
    );
    if (errors.length > 0) throw new ParamValidationError(param, errors);
    return param.buildsInstance ? instances : items;
  }

  /**
   * Builds the instance of a plain value, and validates it when the parameter is validated. A value that
   * class-transformer refuses, as one whose discriminator names no class, has no instance, and that error alone,
   * whether the parameter is validated or not.
   */
  protected async buildValue(
    value: unknown,
    param: ParamMetadata,
    action: Action,
    options: ValidatorOptions,
  ): Promise<BuiltValue> {
    let instance: unknown;
    try {
      instance = this.toInstance(value, param, action);
    } catch (error) {
      if (!(error instanceof TransformationError)) throw error;
      return { instance, errors: [errorOfTransformation(error, param.showsValue ? value : undefined)] };
    }
    if (param.validatorOptions === undefined) return { instance, errors: [] };
    const errors = await this.validateItem(instance, optionsFor(instance, value, action, options, param), param);
    return { instance, errors: clientErrors(errors, value) };
  }

  /**
   * The instance of the class of the parameter for a plain value. A value that is not a plain object is kept, for the
   * validation to reject it. A value nested deeper than class-transformer builds is a 400.
   */
  protected toInstance(value: unknown, param: ParamMetadata, action: Action): unknown {
    const cls = param.classType;
    if (cls === undefined || !param.usesClassTransformer) return value;
    if (typeof value !== 'object' || value === null || Array.isArray(value) || value instanceof cls) return value;
    try {
      // class-transformer creates the instance with no arguments.
      return plainToInstance(cls as new () => object, value, { context: action, ...param.transformOptions });
    } catch (error) {
      if (error instanceof MaxDepthExceededError) {
        throw new ParamDepthExceededError(param, error.maxDepth, { cause: error });
      }
      throw error;
    }
  }

  /**
   * The validation errors of one value of a parameter. A value that is not an object, or is an array, cannot be the
   * instance of the class of the parameter, and is an error too. A value nested deeper than class-validator validates
   * is a 400. A validator that throws rejects.
   */
  protected async validateItem(
    value: unknown,
    options: ValidatorOptions,
    param: ParamMetadata,
  ): Promise<ValidationError[]> {
    try {
      return await validateInstance(value, options);
    } catch (error) {
      if (error instanceof ValidationDepthExceededError) {
        throw new ParamDepthExceededError(param, error.maxDepth, { cause: error });
      }
      throw error;
    }
  }
}

/**
 * The options of the validation of a value, with the names that the client uses. A value that class-transformer did
 * not build, such as an instance that a middleware put in the state or the session, has the names of its class, and is
 * validated as it is, without the whitelist: class-validator would delete its properties without rules, from the object
 * that the application shares with every other request.
 */
function optionsFor(
  instance: unknown,
  value: unknown,
  action: Action,
  options: ValidatorOptions,
  param: ParamMetadata,
): ValidatorOptions {
  return instance === value
    ? { context: action, ...options, whitelist: false, forbidNonWhitelisted: false }
    : { context: action, ...namesOfParam(param).validation, ...options };
}

/**
 * Whether the body of a request came as a form.
 */
function isForm({ request }: Action): boolean {
  const contentType = (request as { headers?: IncomingHttpHeaders }).headers?.['content-type'] ?? '';
  return FORM_MEDIA_TYPES.has(bareMediaType(contentType));
}

/**
 * Whether a value that is not a string already has the type of a String, Number, BigInt, Boolean or Date parameter,
 * named as the parameter's `targetName`: a number, a boolean, or a bigint or a valid Date, which a parser of the
 * application may make.
 */
function hasScalarType(value: unknown, parameterType: string): boolean {
  if (parameterType === 'date') return value instanceof Date && !Number.isNaN(value.getTime());
  return typeof value === parameterType;
}

/**
 * Whether a value is a list or a plain object, as JSON and the query parsers make them.
 */
function isPlainStructure(value: unknown): boolean {
  return Array.isArray(value) || isPlainObject(value);
}
