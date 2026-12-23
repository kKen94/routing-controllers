import type { ValidatorOptions } from '@kken94/class-validator';
import type { ClassTransformOptions } from '@kken94/class-transformer';
import type { ParamType } from '../param-type.type.js';
import type { Action } from '../action.interface.js';
import type { AnyClass } from '../class-constructor.type.js';
import type { StandardSchemaV1 } from '../standard-schema.type.js';

/**
 * Controller metadata used to storage information about registered parameters.
 */
export interface ParamMetadataArgs {
  /**
   * The prototype of the class whose method has the parameter.
   */
  object: object;

  /**
   * Method on which's parameter is attached.
   */
  method: string;

  /**
   * Index (# number) of the parameter in the method signature.
   */
  index: number;

  /**
   * Parameter type.
   */
  type: ParamType;

  /**
   * Parameter name.
   */
  name?: string;

  /**
   * The decorator as written in the code, such as `@QueryParam('limit')`, for the errors about the parameter.
   */
  decorator?: string;

  /**
   * Specifies if parameter should be parsed as json or not.
   */
  parse?: boolean;

  /**
   * Indicates if this parameter is required or not
   */
  required?: boolean;

  /**
   * Gives the value of a custom decorator, from the action and, when `body` is true, from the parsed body.
   */
  transform?: (action: Action, body?: unknown) => unknown;

  /**
   * Whether the `transform` of a custom decorator receives the parsed body.
   */
  body?: boolean;

  /**
   * Extra parameter options.
   */
  extraOptions?: unknown;

  /**
   * Class transform options used to perform plainToInstance operation.
   */
  classTransform?: ClassTransformOptions;

  /**
   * If true, class-validator will be used to validate param object.
   * If validation options are given then it means validation will be applied (is true).
   */
  validate?: boolean | ValidatorOptions;

  /**
   * The type given with the `type` option of the decorator, which wins over the type that TypeScript records.
   */
  explicitType?: AnyClass | BigIntConstructor;

  /**
   * Whether the value is an array: a single value is wrapped, and each item is converted to the type.
   */
  isArray?: boolean;

  /**
   * The Standard Schema validator that validates the value instead of its type, from the `schema` option.
   */
  schema?: StandardSchemaV1;

  /**
   * Whether reflect-metadata was loaded when the decorator ran, that is when the class was defined: the design types
   * are recorded only then.
   */
  polyfillAtDecoration?: boolean;
}
