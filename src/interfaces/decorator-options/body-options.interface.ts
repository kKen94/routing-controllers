import type { ValidatorOptions } from '@kken94/class-validator';
import type { ClassTransformOptions } from '@kken94/class-transformer';
import type { AnyClass } from '../class-constructor.type.js';
import type { StandardSchemaV1 } from '../standard-schema.type.js';

/**
 * Body decorator parameters.
 */
export interface BodyOptions {
  /**
   * Whether a request without a body is a 400. An empty object or list that the client sent is a body, which the
   * validation judges. Without the option, a missing body is `{}`, for the validation and for the action.
   */
  required?: boolean;

  /**
   * Class-transformer options used to perform plainToInstance operation.
   *
   * @see https://github.com/kKen94/class-transformer
   */
  transform?: ClassTransformOptions;

  /**
   * If true, class-validator will be used to validate param object.
   * If validation options are given then class-validator will perform validation with given options.
   *
   * @see https://github.com/kKen94/class-validator
   */
  validate?: boolean | ValidatorOptions;

  /**
   * The options of the body parser of the action: express.json(), or express.text() for the actions that are not
   * JSON, on Express; @koa/bodyparser on Koa. They apply over the `bodyParser` option of the server, and the options
   * of the body decorators of an action are merged in the order of its parameters.
   */
  options?: object;

  /**
   * The type of the body: a class, or Object, String or Array. It wins over the type that TypeScript records with
   * `emitDecoratorMetadata`, and is needed where TypeScript records none. With `isArray`, the type of the items.
   */
  type?: AnyClass;

  /**
   * Whether the body is an array of `type`: each item is built and validated, and a single item is wrapped. A body
   * declared as an array whose `type` is a class is an array of that class even without this option.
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
