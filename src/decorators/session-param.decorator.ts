import type { ParamOptions } from '../interfaces/decorator-options/param-options.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects a Session object property to the controller action parameter.
 * Must be applied on a controller action parameter.
 */
export function SessionParam(propertyName: string, options?: Omit<ParamOptions, 'parse'>): ParamDecorator {
  return paramDecorator(`@SessionParam('${propertyName}')`, {
    type: 'session-param',
    name: propertyName,
    required: options?.required ?? false,
    classTransform: options?.transform,
    // A schema validates the value instead of class-validator.
    validate: options?.schema === undefined ? (options?.validate ?? false) : options.validate,
    explicitType: options?.type,
    isArray: options?.isArray,
    schema: options?.schema,
  });
}
