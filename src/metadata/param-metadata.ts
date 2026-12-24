import type { ValidatorOptions } from '@kken94/class-validator';
import type { ClassTransformOptions } from '@kken94/class-transformer';
import type { ActionMetadata } from './action-metadata.js';
import type { ParamMetadataArgs } from '../interfaces/metadata-args/param-metadata-args.interface.js';
import type { ParamType } from '../interfaces/param-type.type.js';
import type { ParamConversion } from '../interfaces/param-conversion.type.js';
import type { Action } from '../interfaces/action.interface.js';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { RoutingControllersOptions } from '../interfaces/routing-controllers-options.interface.js';
import type { StandardSchemaV1 } from '../interfaces/standard-schema.type.js';
import { getDesignParamTypes, isApplicationClass } from '../utils/design-types.util.js';
import { hidesValues } from '../utils/hidden-values.util.js';

/**
 * The parameter types whose value comes from the request and is converted to the type of the parameter. The values of
 * `@CurrentUser()` and of custom decorators are the application's own, given as they are.
 */
const CONVERTED_TYPES: ReadonlySet<ParamType> = new Set<ParamType>([
  'body',
  'body-param',
  'param',
  'params',
  'query',
  'queries',
  'header',
  'headers',
  'cookie',
  'cookies',
  'session',
  'session-param',
  'state',
  'file',
  'files',
]);

const SCALAR_TYPES: ReadonlySet<unknown> = new Set<unknown>([String, Number, BigInt, Boolean, Date]);

/**
 * Action Parameter metadata.
 */
export class ParamMetadata {
  // -------------------------------------------------------------------------
  // Properties
  // -------------------------------------------------------------------------

  /**
   * Parameter's action.
   */
  actionMetadata: ActionMetadata;

  /**
   * The prototype of the class whose method has the parameter: for an inherited action, the class that declares it.
   */
  object: object;

  /**
   * The class whose method has the parameter.
   */
  target: AnyClass;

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
   * The name of the value that the parameter reads, such as the name of a query parameter or of a header. The
   * decorators that read a whole object, such as `@Body()`, `@QueryParams()` and `@Session()`, and those of
   * `createParamDecorator()` have none, and neither has `@State()` without a name.
   */
  name?: string;

  /**
   * The decorator as written in the code, such as `@QueryParam('limit')`.
   */
  decorator: string;

  /**
   * The type given with the `type` option of the decorator.
   */
  explicitType: AnyClass | BigIntConstructor | undefined;

  /**
   * Whether TypeScript recorded the parameter types of the method, with `emitDecoratorMetadata`.
   */
  hasDesignTypes: boolean;

  /**
   * The type that TypeScript recorded for the parameter, if any.
   */
  designType: unknown;

  /**
   * Whether reflect-metadata was loaded when the class was defined.
   */
  polyfillAtDecoration: boolean;

  /**
   * Parameter target type: the explicit type, else the recorded one.
   */
  targetType: AnyClass | BigIntConstructor | undefined;

  /**
   * Parameter target type's name in lowercase.
   */
  targetName: string;

  /**
   * Indicates if the parameter has a type.
   */
  isTargetObject: boolean;

  /**
   * Specifies if parameter should be parsed as json or not.
   */
  parse: boolean;

  /**
   * Indicates if this parameter is required or not: the option of the decorator, else `defaults.paramOptions`.
   */
  required: boolean;

  /**
   * Whether the value comes from the parsed body: that of `@Body()`, of `@BodyParam()`, and of a custom decorator with
   * `body: true`.
   */
  readsBody: boolean;

  /**
   * Gives the value of a custom decorator, from the action and, when `readsBody` is true, from the parsed body.
   */
  transform?: (action: Action, body?: unknown) => unknown;

  /**
   * Whether the parameter is a list, which wraps a single value: by the `isArray` option, or by its declared type, whose
   * items are then of the `type` option. The type that a parameter with a schema declares says nothing.
   */
  isArray: boolean;

  /**
   * Additional parameter options.
   * For example it can be uploader middleware options or body-parser middleware options.
   */
  extraOptions: unknown;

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
   * The Standard Schema validator that validates the value instead of its type, from the `schema` option.
   */
  schema: StandardSchemaV1 | undefined;

  /**
   * What the type of the parameter makes of its value, or `schema` when its validator does.
   */
  conversion: ParamConversion;

  /**
   * The class of the instance, or of the items, that `class` and `class-array` parameters build.
   */
  classType: AnyClass | undefined;

  /**
   * Whether the action receives the instance that class-transformer builds. Without it, an instance is built only to
   * be validated, and the action receives the plain value: `transformRequest: false` of the action or the controller.
   */
  buildsInstance: boolean;

  /**
   * Whether class-transformer is on, with the `classTransformer` option of the server.
   */
  usesClassTransformer: boolean;

  /**
   * The options of plainToInstance: the `transform` option of the parameter, else `plainToInstanceOptions`.
   */
  transformOptions: ClassTransformOptions | undefined;

  /**
   * The options of the validation, the `validate` option of the parameter merged over the `validation` option of the
   * server; undefined when the parameter is not validated. The errors of the headers, the cookies, the session and the
   * state leave out the values and the targets, `validationError: { value: false, target: false }`, unless the
   * `validate` option of the parameter sets `validationError.value` or `validationError.target` itself.
   */
  validatorOptions: ValidatorOptions | undefined;

  /**
   * Whether the errors of the parameter show its values, as the `validatorOptions` say, or would say for a parameter
   * that is not validated: the error of a discriminator that names no class comes before the validation.
   */
  showsValue: boolean;

  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  constructor(actionMetadata: ActionMetadata, args: ParamMetadataArgs, options: RoutingControllersOptions = {}) {
    this.actionMetadata = actionMetadata;

    this.object = args.object;
    this.target = args.object.constructor;
    this.method = args.method;
    this.extraOptions = args.extraOptions;
    this.index = args.index;
    this.type = args.type;
    this.name = args.name;
    this.decorator = args.decorator ?? `@${args.type}`;
    this.parse = args.parse ?? false;
    // The global default is read here and never written into the args, which other servers share.
    this.required = args.required ?? options.defaults?.paramOptions?.required ?? false;
    this.readsBody = args.type === 'body' || args.type === 'body-param' || args.body === true;
    this.transform = args.transform;
    this.classTransform = args.classTransform;
    this.validate = args.validate;
    this.schema = args.schema;
    this.polyfillAtDecoration = args.polyfillAtDecoration ?? true;

    // The types are read once, from the class that declares the method: an override does not change them.
    const designTypes = getDesignParamTypes(args.object, args.method);
    this.hasDesignTypes = designTypes !== undefined;
    this.designType = designTypes?.[args.index];
    this.explicitType = args.explicitType;
    this.targetType = args.explicitType ?? (typeof this.designType === 'function' ? this.designType : undefined);
    this.isArray = args.isArray === true || (args.schema === undefined && this.designType === Array);
    this.targetName = this.targetType?.name.toLowerCase() ?? '';
    this.isTargetObject = this.targetType !== undefined;

    this.conversion = this.planConversion();
    this.classType =
      this.conversion === 'class' || this.conversion === 'class-array' ? (this.targetType as AnyClass) : undefined;
    this.usesClassTransformer = options.classTransformer ?? true;
    this.buildsInstance = this.usesClassTransformer && actionMetadata.options.transformRequest !== false;
    this.transformOptions = args.classTransform ?? options.plainToInstanceOptions;
    const validation = this.planValidation(options);
    // The option of the parameter, true or options, turns the validation on even when the server turns it off.
    const isValidated = this.validate ?? options.validation ?? true;
    this.validatorOptions = this.classType !== undefined && isValidated !== false ? validation : undefined;
    this.showsValue = validation.validationError?.value !== false;
  }

  // -------------------------------------------------------------------------
  // Private Methods
  // -------------------------------------------------------------------------

  private planConversion(): ParamConversion {
    if (this.schema !== undefined) return 'schema';
    if (!CONVERTED_TYPES.has(this.type)) return 'none';
    const type = this.targetType;
    if (type === undefined) return this.parse ? 'json' : 'none';
    if (SCALAR_TYPES.has(type)) return 'scalar';
    if (type === Array) return 'array';
    if (type === Object) return 'json';
    // Runtime classes such as Buffer or Map are given as the request has them.
    if (!isApplicationClass(type)) return 'none';
    return this.isArray ? 'class-array' : 'class';
  }

  private planValidation(options: RoutingControllersOptions): ValidatorOptions {
    const own = typeof this.validate === 'object' ? this.validate : undefined;
    const merged = { ...(typeof options.validation === 'object' ? options.validation : undefined), ...own };
    if (!hidesValues(this.type)) return merged;
    // Only the parameter itself, not the options of the server, gives such values back to the errors: as values, or
    // inside the target, the object validated, which holds them all.
    const ownError = own?.validationError;
    return {
      ...merged,
      validationError: {
        ...merged.validationError,
        value: ownError?.value ?? false,
        target: ownError?.target ?? false,
      },
    };
  }
}
