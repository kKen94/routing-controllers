import type { ValidatorOptions } from '@kken94/class-validator';
import type { ClassTransformOptions } from '@kken94/class-transformer';
import type { AnyClass } from '../class-constructor.type.js';
import type { StandardSchemaV1 } from '../standard-schema.type.js';

/**
 * Extra options set to the parameter decorators.
 */
export interface ParamOptions {
  /**
   * If set to true then parameter will be required.
   * If user performs a request and required parameter is not in a request then routing-controllers will throw an error.
   */
  required?: boolean;

  /**
   * If set to true then parameter will be parsed to json.
   * Parsing is automatically done if parameter type is a class type. The decorators of the session and of the state do
   * not take this option, since a string that the server stored is never parsed, nor do those of a whole object.
   */
  parse?: boolean;

  /**
   * Class transform options used to perform plainToInstance operation.
   */
  transform?: ClassTransformOptions;

  /**
   * If true, class-validator will be used to validate param object.
   * If validation options are given then class-validator will perform validation with given options.
   */
  validate?: boolean | ValidatorOptions;

  /**
   * The type of the value: String, Number, BigInt, Boolean, Date, Array, Object or a class. It wins over the type
   * that TypeScript records with `emitDecoratorMetadata`, and is needed where TypeScript records none: without
   * reflect-metadata, with compilers that do not emit decorator metadata, and for types such as `T | undefined` under
   * `strictNullChecks`, which TypeScript records as Object. With `isArray`, the type of the items.
   */
  type?: AnyClass | BigIntConstructor;

  /**
   * Force value to be cast as an array: a single value is wrapped, and each item is converted to `type`. A parameter
   * declared as an array needs no option: `type` is then the type of its items. The decorators of a whole object do not
   * take it.
   */
  isArray?: boolean;

  /**
   * Validates the value with a [Standard Schema](https://standardschema.dev) validator, such as one of zod, valibot or
   * ArkType, instead of a class: the action receives what the schema returns, and a value that it rejects is a 400
   * `ParamSchemaError`. The schema receives the value as the request has it, and runs on a missing value too, so that
   * its defaults apply. It takes the place of the conversions, of class-transformer and of class-validator, so that
   * `transform`, `validate`, `type` and `isArray` cannot be given with it.
   */
  schema?: StandardSchemaV1;
}

/**
 * The options of the decorators of a whole object, such as `@QueryParams()` and `@Session()`: those of one value,
 * without `parse` and `isArray`, since the object is neither a string of JSON nor a list.
 */
export type ObjectParamOptions = Omit<ParamOptions, 'isArray' | 'parse'>;
