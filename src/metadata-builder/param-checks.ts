import { defaultMetadataStorage, type ClassTransformOptions } from '@kken94/class-transformer';
import { getMetadataStorage, ValidationTypes, type ValidatorOptions } from '@kken94/class-validator';
import type { AnyClass } from '../interfaces/class-constructor.type.js';
import type { ParamProblem } from '../interfaces/param-problem.interface.js';
import type { ParamType } from '../interfaces/param-type.type.js';
import type { ControllerMetadata } from '../metadata/controller-metadata.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { nameOf } from '../utils/class-name.util.js';
import { canReadDesignTypes, getDesignType, isBuiltInType } from '../utils/design-types.util.js';

/**
 * The parameter types whose value is converted by its type, so that a parameter without a known type would silently
 * be neither converted nor validated.
 */
const TYPED_PARAMS: ReadonlySet<ParamType> = new Set<ParamType>([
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
]);

/**
 * The parameter types whose value may be a plain string, which the Object type would parse as JSON.
 */
const STRING_SOURCES: ReadonlySet<ParamType> = new Set<ParamType>([
  'param',
  'query',
  'header',
  'cookie',
  'body-param',
  'session-param',
]);

/**
 * The parameter types that read a map of strings, such as the query string, whose class gets each string converted
 * to the design type of its property.
 */
const STRING_MAP_TYPES: ReadonlySet<ParamType> = new Set<ParamType>(['queries', 'headers', 'params', 'cookies']);

/**
 * The recorded types of a parameter that can take the Buffer of `@RawBody()`: those of the bytes, and those that say
 * nothing of the value, Object for a union, an interface or no type, and Function for a type-only import.
 */
const RAW_BODY_TYPES: ReadonlySet<unknown> = new Set<unknown>([Buffer, Uint8Array, Object, Function]);

/**
 * The parameter types whose decorators have no `validate` option, which the messages cannot offer as a fix: the
 * uploads.
 */
const WITHOUT_VALIDATE_OPTION: ReadonlySet<ParamType> = new Set<ParamType>(['file', 'files']);

/**
 * The values that a request has besides those that a class declares, for the messages: the client and the browser add
 * headers and cookies, and the session middleware fields of its own to every session, so that `forbidNonWhitelisted`
 * would refuse requests that neither the client nor the application can change.
 */
const OTHER_VALUES: Partial<Record<ParamType, string>> = {
  headers: 'headers, and every request has others, such as Host and User-Agent',
  cookies: 'cookies, and a request can have others, such as those of the other applications of its domain',
  session:
    'fields of the session, and every session has others of its own, such as cookie with express-session and ' +
    'isNew with koa-session',
};

/**
 * Takes the message of a problem.
 */
type Report = (message: string) => void;

/**
 * What the checks need to know about the server.
 */
export interface ParamCheckOptions {
  /**
   * Whether the server has a `currentUserChecker`.
   */
  hasCurrentUserChecker: boolean;

  /**
   * Why the driver of the server cannot give a value to a parameter, if it cannot: `@State()` on Express, or an
   * upload without the upload engine.
   */
  findDriverProblem?: (param: ParamMetadata) => string | undefined;
}

/**
 * Finds the parameters of the actions that cannot be handled as declared: those whose type is unknown, and those
 * whose validation is misconfigured so that it would reject every request or check nothing. A class problem shared by
 * several parameters is reported once, with the first of them.
 */
export function findParamProblems(
  controllers: readonly ControllerMetadata[],
  options: ParamCheckOptions,
): ParamProblem[] {
  const params = controllers.flatMap(controller => controller.actions.flatMap(action => action.params));
  return collectProblems(params, (param, report, reportOnce) => {
    checkParam(param, options, report, reportOnce);
  });
}

/**
 * Finds the parameters whose types are unknown, their own or those of the properties of their class, which the OpenAPI
 * document would describe with empty or wrong schemas. A type recorded as Object, as that of an interface, is known to
 * describe nothing.
 */
export function findUnknownTypes(params: readonly ParamMetadata[]): ParamProblem[] {
  return collectProblems(params, (param, report, reportOnce) => {
    const unknownType = param.schema === undefined ? findUnknownType(param) : undefined;
    if (unknownType !== undefined) report(unknownType);
    checkPropertyTypes(param, reportOnce);
  });
}

/**
 * The problems that a check reports for each parameter, in the order of the parameters.
 */
function collectProblems(
  params: readonly ParamMetadata[],
  check: (param: ParamMetadata, report: Report, reportOnce: Report) => void,
): ParamProblem[] {
  const problems: ParamProblem[] = [];
  const reportedClassProblems = new Set<string>();
  for (const param of params) {
    const action = param.actionMetadata;
    const report = (message: string): void => {
      problems.push({
        className: nameOf(action.target),
        method: action.method,
        ...(param.target === action.target ? {} : { declaredIn: nameOf(param.target) }),
        index: param.index,
        decorator: param.decorator,
        message,
      });
    };
    const reportOnce = (message: string): void => {
      if (reportedClassProblems.has(message)) return;
      reportedClassProblems.add(message);
      report(message);
    };
    check(param, report, reportOnce);
  }
  return problems;
}

/**
 * Reports what is wrong with a parameter: through `report` the problems of the parameter itself, through `reportOnce`
 * those of a class, which other parameters can share.
 */
function checkParam(param: ParamMetadata, options: ParamCheckOptions, report: Report, reportOnce: Report): void {
  if (param.schema !== undefined) findSchemaProblems(param).forEach(report);
  // The type of a parameter with a schema is not read: the types that a schema infers are Object at run time.
  const typeProblem = param.schema === undefined ? findTypeProblem(param) : undefined;
  if (typeProblem !== undefined) report(typeProblem);

  const driverProblem = options.findDriverProblem?.(param);
  if (driverProblem !== undefined) report(driverProblem);

  if (param.type === 'current-user' && !options.hasCurrentUserChecker) {
    report('@CurrentUser() needs the currentUserChecker option of the server.');
  }

  if (param.type === 'raw-body') checkRawBody(param, report);

  const cls = param.classType;
  if (cls === undefined) return;
  if (param.type === 'param') {
    report(
      `a route parameter is a string, which cannot become an instance of ${nameOf(cls)} nor be validated: ` +
        'give it a type such as String or Number, or read the route parameters with @Params().',
    );
    return;
  }
  checkPropertyTypes(param, reportOnce);
  checkValidation(param, cls, report, reportOnce);
}

/**
 * Reports a raw body whose bytes the parameter cannot take, or that the uploads of the same action read too.
 */
function checkRawBody(param: ParamMetadata, report: Report): void {
  const type = param.targetType;
  if (type !== undefined && !RAW_BODY_TYPES.has(type)) {
    report(
      `the raw body is a Buffer, which is not an instance of ${nameOf(type)}: declare the parameter as a Buffer or a ` +
        "Uint8Array, and read a text from the Buffer with toString('utf8').",
    );
  }
  if (param.actionMetadata.isFileUsed || param.actionMetadata.isFilesUsed) {
    report(
      'the action also has @UploadedFile() or @UploadedFiles(), and each of them reads the whole body: receive the ' +
        'files with another action.',
    );
  }
}

/**
 * Reports the class of a map of strings, such as the query string, whose properties have no types. The controller has
 * its own, so reflect-metadata and the compiler work: a class without them was defined apart. Without types anywhere,
 * the type problem of the parameter, or the README, says what to do.
 */
function checkPropertyTypes(param: ParamMetadata, reportOnce: Report): void {
  if (param.classType === undefined || !param.hasDesignTypes || !STRING_MAP_TYPES.has(param.type)) return;
  for (const message of findPropertyTypeProblems(param.classType)) reportOnce(message);
}

/**
 * Reports a validation of a parameter of a class that would check nothing, or let through what it should stop.
 */
function checkValidation(param: ParamMetadata, cls: AnyClass, report: Report, reportOnce: Report): void {
  const validatorOptions = param.validatorOptions;
  if (validatorOptions === undefined) return;
  const hasValidateOption = !WITHOUT_VALIDATE_OPTION.has(param.type);
  if (!param.usesClassTransformer) {
    report(
      `it is validated against ${nameOf(cls)}, but the classTransformer option of the server is false, so ` +
        'no instance is built and nothing would be validated: turn classTransformer on, or ' +
        (hasValidateOption
          ? 'set `validate: false` on the parameter.'
          : 'declare the parameter with an interface, which is not validated.'),
    );
    return;
  }
  const others = OTHER_VALUES[param.type];
  if (others !== undefined && validatorOptions.whitelist === true && validatorOptions.forbidNonWhitelisted === true) {
    report(
      `${nameOf(cls)} declares only some of the ${others}: with \`forbidNonWhitelisted\` such requests would ` +
        'get a 400. Set `validate: { forbidNonWhitelisted: false }` on the parameter, so that the others are ' +
        'stripped instead.',
    );
  }
  if (!param.buildsInstance && validatorOptions.whitelist === true && validatorOptions.forbidNonWhitelisted !== true) {
    report(
      'with `transformRequest: false` the action receives the value of the request, which the whitelist does ' +
        `not strip, so the properties without rules in ${nameOf(cls)} would reach it: set ` +
        '`forbidNonWhitelisted: true` to answer them with a 400, or remove `transformRequest: false` so that ' +
        'the action receives the stripped instance.',
    );
  }
  const noRules: NoRulesMessage = (className, path) =>
    path === undefined
      ? `${className} has no validation rules, so with forbidUnknownValues every request would get a 400 ` +
        `(unknownValue): add rules to ${className}, ` +
        (hasValidateOption ? 'set `validate: false` on the parameter, or set ' : 'or set ') +
        '`validation: { forbidUnknownValues: false }`.'
      : `${className}, the class of ${path}, has no validation rules, so with forbidUnknownValues every ` +
        `request with a value for it would get a 400 (unknownValue): add rules to ${className}, or set ` +
        '`validation: { forbidUnknownValues: false }`.';
  for (const message of findClassProblems(cls, validatorOptions, param.transformOptions, noRules)) {
    reportOnce(message);
  }
}

/**
 * Why the `schema` option of a parameter cannot work: it is no Standard Schema validator, or it comes with options
 * that it replaces.
 */
function findSchemaProblems(param: ParamMetadata): string[] {
  if (!isStandardSchema(param.schema)) {
    return ['the schema option needs a Standard Schema validator: an object with a `~standard` property of version 1.'];
  }
  const replaced = Object.entries({
    transform: param.classTransform,
    validate: param.validate,
    type: param.explicitType,
    isArray: param.isArray || undefined,
  }).flatMap(([option, value]) => (value === undefined ? [] : [`\`${option}\``]));
  return replaced.length === 0
    ? []
    : [
        'the schema option replaces the conversion and the validation of the parameter: remove ' +
          `${replaced.join(', ')}.`,
      ];
}

/**
 * Whether a value is a validator of Standard Schema 1: an object, or a function as some libraries make them, whose
 * `~standard` property has the version 1 and a `validate` function.
 */
function isStandardSchema(value: unknown): boolean {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return false;
  const standard: unknown = Reflect.get(value, '~standard');
  return (
    typeof standard === 'object' &&
    standard !== null &&
    Reflect.get(standard, 'version') === 1 &&
    typeof Reflect.get(standard, 'validate') === 'function'
  );
}

/**
 * Why the type of a parameter is unknown or unusable, if it is.
 */
function findTypeProblem(param: ParamMetadata): string | undefined {
  const unknownType = findUnknownType(param);
  if (unknownType !== undefined) return unknownType;
  if (
    param.explicitType === undefined &&
    param.designType === Object &&
    STRING_SOURCES.has(param.type) &&
    !param.parse
  ) {
    return (
      'its type was recorded as Object, which parses the value as JSON: that is what TypeScript records for a ' +
      'union with undefined or null under strict, an interface, any or unknown. Write `name?: T` instead of ' +
      '`T | undefined`, or give the decorator `{ type: T }` (`{ type: Object }` or `parse: true` for JSON).'
    );
  }
  return undefined;
}

/**
 * Why the type of a parameter is unknown, if it is: none was recorded, or one that says nothing of the value.
 */
function findUnknownType(param: ParamMetadata): string | undefined {
  if (!TYPED_PARAMS.has(param.type) || param.explicitType !== undefined) return undefined;

  if (!param.hasDesignTypes) {
    if (!canReadDesignTypes()) {
      return (
        'reflect-metadata is not loaded, so the type of the parameter is unknown: install it and make ' +
        "`import 'reflect-metadata'` the first import of the entry file, or give the decorator `{ type }`."
      );
    }
    if (!param.polyfillAtDecoration) {
      return (
        `reflect-metadata was loaded after the module of ${nameOf(param.target)}, so the type of the parameter ` +
        'is unknown: make it the first import of the entry file, or run `node --import reflect-metadata`.'
      );
    }
    return (
      'the compiler emitted no decorator metadata, so the type of the parameter is unknown (esbuild, tsx, swc ' +
      'without jsc.transform.decoratorMetadata, Babel without babel-plugin-transform-typescript-metadata, or Bun, ' +
      'Deno or Vitest without emitDecoratorMetadata): enable it, or give the decorator `{ type: X }`.'
    );
  }

  const type = param.designType;
  if (typeof type !== 'function') {
    return 'TypeScript recorded no type for the parameter: give the decorator `{ type: X }`.';
  }
  if (type === Function) {
    return (
      'its type was recorded as Function, which a type-only import (`import type`) or a function type gives: ' +
      'import the class as a value, or give the decorator `{ type: X }`.'
    );
  }
  return undefined;
}

/**
 * Why the strings of a map, such as the query string, would reach the properties of a class unconverted: no type was
 * recorded for any property with rules that a class of its hierarchy declares, as when the module of that class was
 * evaluated before reflect-metadata. Each class is checked on its own, since its module may
 * have been evaluated at another time. Only a class none of whose properties has a type is reported: TypeScript
 * records one for nearly every decorated property, Object for `T | undefined` included.
 */
function findPropertyTypeProblems(root: AnyClass): string[] {
  const propertiesByClass = new Map<AnyClass, Set<string>>();
  for (const rule of getMetadataStorage().getTargetValidationMetadatas(root, false, false)) {
    const properties = propertiesByClass.get(rule.target) ?? new Set<string>();
    properties.add(rule.propertyName);
    propertiesByClass.set(rule.target, properties);
  }
  const problems: string[] = [];
  for (const [cls, properties] of propertiesByClass) {
    const prototype = cls.prototype as object;
    if ([...properties].some(property => getDesignType(prototype, property) !== undefined)) continue;
    problems.push(
      `no types were recorded for the properties of ${nameOf(cls)}, so the strings of the request would reach ` +
        `them unconverted: the module of ${nameOf(cls)} was evaluated before reflect-metadata, or compiled without ` +
        "emitDecoratorMetadata. Make `import 'reflect-metadata'` the first import of the entry file, or run " +
        '`node --import reflect-metadata`.',
    );
  }
  return problems;
}

/**
 * The problem of a class without validation rules, by its name: the validated class itself when `path` is undefined,
 * else the class of the nested property at `path`, such as `Order.address`.
 */
export type NoRulesMessage = (className: string, path: string | undefined) => string;

/**
 * The problems of a class that a value is validated against, a parameter or a response, and of the classes nested in
 * it: no rules while forbidUnknownValues rejects such values, which `noRulesMessage` describes, and
 * `@ValidateNested()` properties whose class class-transformer cannot know.
 */
export function findClassProblems(
  root: AnyClass,
  validatorOptions: ValidatorOptions,
  transformOptions: ClassTransformOptions | undefined,
  noRulesMessage: NoRulesMessage,
): string[] {
  const problems: string[] = [];
  const forbidsUnknownValues = validatorOptions.forbidUnknownValues !== false;
  const seen = new Set<AnyClass>();

  const check = (cls: AnyClass, path: string | undefined): void => {
    if (seen.has(cls)) return;
    seen.add(cls);
    const rules = getMetadataStorage().getTargetValidationMetadatas(cls, false, false);
    if (rules.length === 0 && forbidsUnknownValues) problems.push(noRulesMessage(nameOf(cls), path));
    const nestedProperties = new Set(
      rules.filter(rule => rule.type === ValidationTypes.NESTED_VALIDATION).map(rule => rule.propertyName),
    );
    for (const property of nestedProperties) {
      const propertyPath = `${nameOf(cls)}.${property}`;
      const nested = findNestedClasses(cls, property, transformOptions);
      if (nested === undefined) {
        problems.push(
          `${propertyPath} has @ValidateNested() but no class for its value, which would stay a plain object ` +
            `and fail or skip its validation: add @Type(() => TheClass) to ${propertyPath}.`,
        );
        continue;
      }
      for (const nestedClass of nested) {
        if (!isBuiltInType(nestedClass)) check(nestedClass, propertyPath);
      }
    }
  };

  check(root, undefined);
  return problems;
}

/**
 * The classes that class-transformer builds for the value of a property, as it decides them: `@Type`, else the
 * `targetMaps` option, else, with `enableImplicitConversion`, the declared type. Undefined when it builds none. A type
 * function that needs the value to choose gives no class here, and is trusted.
 */
function findNestedClasses(
  cls: AnyClass,
  property: string,
  transformOptions: ClassTransformOptions | undefined,
): AnyClass[] | undefined {
  const metadata = defaultMetadataStorage.findTypeMetadata(cls, property);
  if (metadata !== undefined) {
    const subTypes = metadata.options.discriminator?.subTypes;
    if (subTypes !== undefined) return subTypes.map(subType => subType.value);
    try {
      const type: unknown = metadata.typeFunction({ newObject: {}, object: {}, property });
      return typeof type === 'function' ? [type as AnyClass] : [];
    } catch {
      return [];
    }
  }
  if (transformOptions?.targetMaps !== undefined) {
    // As class-transformer reads them: every map of the class, the last that names the property winning, and only by
    // an own key, so that a property named toString never gets the function of Object.prototype as its class.
    let mapped: AnyClass | undefined;
    for (const map of transformOptions.targetMaps) {
      const named = map.target === cls && Object.hasOwn(map.properties, property);
      if (named && map.properties[property]) mapped = map.properties[property];
    }
    return mapped === undefined ? undefined : [mapped];
  }
  if (transformOptions?.enableImplicitConversion === true) {
    const declared = getDesignType(cls.prototype as object, property);
    if (declared !== undefined && declared !== Object && declared !== Array && declared !== Set && declared !== Map) {
      return [declared];
    }
  }
  return undefined;
}
