import { MaxDepthExceededError, plainToInstance } from '@kken94/class-transformer';
import { ValidationDepthExceededError, ValidationError, type ValidatorOptions } from '@kken94/class-validator';
import type { Action } from '../interfaces/action.interface.js';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { ParamType } from '../interfaces/param-type.type.js';
import type { BaseDriver } from './base-driver.js';
import { ParameterParseJsonError } from '../error/parameter-parse-json-error.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { ParamRequiredError } from '../error/param-required-error.js';
import { ParamValidationError } from '../error/param-validation-error.js';
import { AuthorizationRequiredError } from '../error/authorization-required-error.js';
import { CurrentUserCheckerNotDefinedError } from '../error/current-user-checker-not-defined-error.js';
import { ParamDepthExceededError } from '../error/param-depth-exceeded-error.js';
import { ParamNormalizationError } from '../error/param-normalization-error.js';
import { ParamSchemaError } from '../error/param-schema-error.js';
import type { StandardSchemaV1 } from '../interfaces/standard-schema.type.js';
import { getDesignType } from '../utils/design-types.util.js';
import { parseDateTime, parseDecimal } from '../utils/strict-conversions.util.js';
import { validateInstance } from '../utils/validate-instance.util.js';

/**
 * The parameter types whose value is an object that the framework gives even when the request has nothing for it,
 * such as `{}` for a request without a query string: for them, an object without keys is missing too.
 */
const COLLECTION_TYPES: ReadonlySet<ParamType> = new Set<ParamType>(['queries', 'headers', 'params', 'cookies']);

/**
 * The parameter types whose value is an object of strings, one per name, that a class with typed properties describes:
 * each string is converted to the type of its property before the instance is built.
 */
const STRING_MAP_TYPES: ReadonlySet<ParamType> = new Set<ParamType>(['queries', 'headers', 'params', 'cookies']);

/**
 * The parameter types whose value the client chose, which a String, Number, Boolean or Date parameter must not receive
 * as a list or an object. The body itself is left out: a missing one is `{}`, which an optional text body receives
 * too.
 */
const CLIENT_VALUE_TYPES: ReadonlySet<ParamType> = new Set<ParamType>([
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
 * How the errors about a parameter name it: its name, else its decorator.
 */
function labelOf(param: ParamMetadata): string {
  return param.name ?? param.decorator;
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
    // A missing body is an empty one from here on, so that a validated body is never skipped.
    if (param.type === 'body') value ??= {};
    if (param.type === 'raw-body') value ??= Buffer.alloc(0);

    // A schema runs on a missing value too, so that its defaults apply.
    if (param.schema !== undefined) return this.validateSchema(value, param.schema, param);
    if (value === null || value === undefined) return value;
    return this.normalizeParamValue(value, param);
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
      COLLECTION_TYPES.has(param.type) &&
      typeof value === 'object' &&
      value !== null &&
      Object.keys(value).length === 0;
    // a multipart request that carries other fields but no file arrives as an empty array, not as undefined
    const isEmptyFileList = param.type === 'files' && Array.isArray(value) && value.length === 0;
    if (isValueEmpty || isEmptyCollection || isEmptyFileList) throw new ParamRequiredError(param);
  }

  /**
   * Converts the value to the type of the parameter, and builds and validates its class instances.
   */
  protected async normalizeParamValue(value: unknown, param: ParamMetadata): Promise<unknown> {
    switch (param.conversion) {
      case 'scalar':
        return this.normalizeScalarValue(value, param);

      case 'array':
        return this.normalizeArrayValue(value, param);

      case 'json':
        return this.parseValue(value, labelOf(param));

      case 'class':
        return this.buildInstance(this.prepareObjectValue(value, param), param);

      case 'class-array': {
        // A repeated query parameter gives a list of strings, each parsed as a single value is.
        const parsed =
          param.type === 'query' && Array.isArray(value)
            ? value.map((item: unknown) => this.parseValue(item, labelOf(param)))
            : this.parseValue(value, labelOf(param));
        // A single item, such as one query value, is a list of one.
        const items = Array.isArray(parsed) ? (parsed as unknown[]) : [parsed];
        return this.buildInstances(items, param);
      }

      // handle() gives the value of a parameter with a schema to the validator of the schema.
      case 'none':
      case 'schema':
        return value;
    }
  }

  /**
   * The output of the Standard Schema validator of a parameter for its value, which `parse: true` parses as JSON
   * first. A rejected value is a ParamSchemaError; a validator that throws rejects, as a server error.
   */
  protected async validateSchema(value: unknown, schema: StandardSchemaV1, param: ParamMetadata): Promise<unknown> {
    const input = param.parse ? this.parseValue(value, labelOf(param)) : value;
    // The validator answers at once, or with a promise.
    const result = await schema['~standard'].validate(input);
    if (result.issues !== undefined) throw new ParamSchemaError(param, result.issues);
    return result.value;
  }

  /**
   * Converts the value of an untyped array parameter: a single value, such as a string of the query or a number of a
   * JSON body, is a list of one. An object, such as `tags[a]=1` of the extended query parser, is no list; nor is a list
   * from the query, the route, a header or a cookie with an object among its items. The items of a list from a JSON
   * body keep their JSON types: the `type` option or a class checks them.
   */
  protected normalizeArrayValue(value: unknown, param: ParamMetadata): unknown {
    const isObject = CLIENT_VALUE_TYPES.has(param.type) && isPlainStructure(value) && !Array.isArray(value);
    const hasObjectItem = STRING_LIST_TYPES.has(param.type) && Array.isArray(value) && value.some(isPlainStructure);
    if (isObject || hasObjectItem) throw new ParamNormalizationError(labelOf(param), param.targetName);
    return typeof value === 'object' ? value : [value];
  }

  /**
   * Converts a value of a String, Number, Boolean or Date parameter: a string, or each string of an array. Only a
   * parameter declared as a list, with `isArray` or an array type, takes a list from the client: for any other, a
   * repeated query parameter would slip a list past checks such as `limit > 100`. Such a parameter receives a single
   * value, such as a string of the query or a number of a JSON body, as a list of one.
   */
  protected normalizeScalarValue(value: unknown, param: ParamMetadata): unknown {
    const isList = param.isArray || param.designType === Array;
    if (Array.isArray(value)) {
      if (CLIENT_VALUE_TYPES.has(param.type) && !isList) {
        throw new ParamNormalizationError(labelOf(param), param.targetName);
      }
      return value.map((item: unknown) => this.normalizeOneScalar(item, param));
    }
    const normalizedValue = this.normalizeOneScalar(value, param);
    return isList && typeof value !== 'object' ? [normalizedValue] : normalizedValue;
  }

  /**
   * Converts one value to a String, Number, Boolean or Date. A string is converted, and a number gives a Date. Any
   * other value that the client sent must already have the declared type: a JSON body keeps the types of its values,
   * and `123` is no string, `1` no boolean, and a list or an object, such as `{"$ne": null}`, none of these types. The
   * values of the server, such as those of the session, are kept as they are.
   */
  protected normalizeOneScalar(value: unknown, param: ParamMetadata): unknown {
    const parameterName = labelOf(param);
    const parameterType = param.targetName;
    if (typeof value === 'string') {
      return this.normalizeStringValue(value, parameterName, parameterType, QUERY_TYPES.has(param.type));
    }
    // A JSON number for a Date, which class-transformer used to build.
    if (parameterType === 'date' && typeof value === 'number') {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) throw new ParamNormalizationError(parameterName, parameterType);
      return date;
    }
    if (CLIENT_VALUE_TYPES.has(param.type) && !hasScalarType(value, parameterType)) {
      throw new ParamNormalizationError(parameterName, parameterType);
    }
    return value;
  }

  /**
   * Converts a string to a number, a boolean or a Date, strictly: a number from a finite decimal number, such as `42`
   * or `-1.5e3`, a boolean from `true`, `1`, `false` or `0`, and a Date from a date-time of RFC 3339 with an offset,
   * such as `2026-12-16T10:00:00Z`, whose fields are a real date and time. The empty string is a boolean, true, only
   * from the query string, where `?debug` is a flag. Anything else, a blank string, `0x10`, `Infinity` or a date
   * without an offset included, is a `ParamNormalizationError`.
   */
  protected normalizeStringValue(
    value: string,
    parameterName: string,
    parameterType: string,
    fromQuery: boolean,
  ): unknown {
    switch (parameterType) {
      case 'number': {
        const number = parseDecimal(value);
        if (number === undefined) throw new ParamNormalizationError(parameterName, parameterType);
        return number;
      }

      case 'boolean':
        if (value === 'true' || value === '1' || (value === '' && fromQuery)) {
          return true;
        } else if (value === 'false' || value === '0') {
          return false;
        } else {
          throw new ParamNormalizationError(parameterName, parameterType);
        }

      case 'date': {
        const date = parseDateTime(value);
        if (date === undefined) throw new ParamNormalizationError(parameterName, parameterType);
        return date;
      }

      case 'string':
      default:
        return value;
    }
  }

  /**
   * Parses string value into a JSON object.
   */
  protected parseValue(value: unknown, label: string): unknown {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value) as unknown;
    } catch (error) {
      throw new ParameterParseJsonError(label, { cause: error });
    }
  }

  /**
   * The value of a class parameter before its instance is built: parsed when it is a string, and for the objects of
   * strings such as the query, a copy whose strings are converted to the types of the properties of the class. The
   * request keeps its own objects.
   */
  protected prepareObjectValue(value: unknown, param: ParamMetadata): unknown {
    const parsed = this.parseValue(value, labelOf(param));
    const cls = param.classType;
    if (!STRING_MAP_TYPES.has(param.type) || cls === undefined || typeof parsed !== 'object' || parsed === null) {
      return parsed;
    }
    // No prototype: a key such as __proto__ is a plain key of the copy, as in the request.
    const copy = Object.create(null) as Record<string, unknown>;
    const fromQuery = QUERY_TYPES.has(param.type);
    for (const [key, item] of Object.entries(parsed)) {
      const propertyType = typeof item === 'string' ? getDesignType(cls.prototype as object, key) : undefined;
      copy[key] =
        propertyType === undefined ? item : this.normalizeProperty(item as string, key, propertyType, fromQuery);
    }
    return copy;
  }

  /**
   * Converts the string of one property to the type of the property: `fromQuery` tells whether it comes from the query
   * string, where the empty string of a boolean is a flag.
   */
  protected normalizeProperty(value: string, key: string, type: AnyClass, fromQuery: boolean): unknown {
    if (type === String || type === Number || type === Boolean || type === Date) {
      return this.normalizeStringValue(value, key, type.name.toLowerCase(), fromQuery);
    }
    if (type === Array) return [value];
    // An object or a class, given as JSON; class-transformer builds the nested instance from it.
    return this.parseValue(value, key);
  }

  /**
   * Builds the instance of a class parameter and validates it.
   */
  protected async buildInstance(value: unknown, param: ParamMetadata): Promise<unknown> {
    const instance = this.toInstance(value, param);
    if (param.validatorOptions !== undefined) {
      await this.validateValue(instance, optionsFor(instance, value, param.validatorOptions), param);
    }
    return param.buildsInstance ? instance : value;
  }

  /**
   * Builds and validates the instances of an array parameter. An invalid item gives one error whose property is its
   * index and whose children are its errors, as class-validator reports the items of an array property.
   */
  protected async buildInstances(items: unknown[], param: ParamMetadata): Promise<unknown[]> {
    const instances = items.map(item => this.toInstance(item, param));
    const options = param.validatorOptions;
    if (options !== undefined) {
      const errors: ValidationError[] = [];
      for (const [index, instance] of instances.entries()) {
        const children = await this.validateItem(instance, optionsFor(instance, items[index], options), param);
        if (children.length > 0) errors.push(this.itemError(index, items[index], instances, children, options));
      }
      if (errors.length > 0) throw new ParamValidationError(param, errors);
    }
    return param.buildsInstance ? instances : items;
  }

  /**
   * The instance of the class of the parameter for a plain value. A value that is not a plain object is kept, for the
   * validation to reject it. A value nested deeper than class-transformer builds is a 400.
   */
  protected toInstance(value: unknown, param: ParamMetadata): unknown {
    const cls = param.classType;
    if (cls === undefined || !param.usesClassTransformer) return value;
    if (typeof value !== 'object' || value === null || Array.isArray(value) || value instanceof cls) return value;
    try {
      // class-transformer creates the instance with no arguments.
      return plainToInstance(cls as new () => object, value, param.transformOptions);
    } catch (error) {
      if (error instanceof MaxDepthExceededError) {
        throw new ParamDepthExceededError(param, error.maxDepth, { cause: error });
      }
      throw error;
    }
  }

  /**
   * Validates the instance of a parameter. A value that is not an object, or is an array, cannot be the instance of
   * the class of the parameter, and is an error too. A validator that throws rejects.
   */
  protected async validateValue(value: unknown, options: ValidatorOptions, param: ParamMetadata): Promise<void> {
    const errors = await this.validateItem(value, options, param);
    if (errors.length > 0) throw new ParamValidationError(param, errors);
  }

  /**
   * The validation errors of one value of a parameter. A value nested deeper than class-validator validates is a 400.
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

  /**
   * The error of an invalid item of an array parameter. As class-validator does for the items of an array property,
   * its target, when exposed, is the array, and its value, unless hidden, is the item.
   */
  protected itemError(
    index: number,
    value: unknown,
    instances: unknown[],
    children: ValidationError[],
    options: ValidatorOptions,
  ): ValidationError {
    const error = new ValidationError();
    if (options.validationError?.target === true) error.target = instances;
    if (options.validationError?.value !== false) error.value = value;
    error.property = String(index);
    error.children = children;
    error.constraints = {};
    return error;
  }
}

/**
 * The options of the validation of a value. A value that class-transformer did not copy, such as an instance that a
 * middleware put in the state or the session, is validated as it is, without the whitelist: class-validator would
 * delete its properties without rules, from the object that the application shares with every other request.
 */
function optionsFor(instance: unknown, value: unknown, options: ValidatorOptions): ValidatorOptions {
  return instance === value ? { ...options, whitelist: false, forbidNonWhitelisted: false } : options;
}

/**
 * Whether a value that is not a string already has the type of a String, Number, Boolean or Date parameter, named
 * as the parameter's `targetName`: a number, a boolean, or a valid Date, which a parser of the application may make.
 */
function hasScalarType(value: unknown, parameterType: string): boolean {
  if (parameterType === 'date') return value instanceof Date && !Number.isNaN(value.getTime());
  return typeof value === parameterType;
}

/**
 * Whether a value is a list or a plain object, as JSON and the query parsers make them.
 */
function isPlainStructure(value: unknown): boolean {
  if (Array.isArray(value)) return true;
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
