import type { ParamOptions } from '../interfaces/decorator-options/param-options.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects a Session object property to the controller action parameter.
 * Must be applied on a controller action parameter.
 */
export function SessionParam(propertyName: string, options?: ParamOptions): ParamDecorator {
  return paramDecorator(`@SessionParam('${propertyName}')`, {
    type: 'session-param',
    name: propertyName,
    // The values of the session are kept as they were stored, never as strings to parse.
    parse: false,
    required: options?.required ?? false,
    classTransform: options?.transform,
    // A schema validates the value instead of class-validator.
    validate: options?.schema === undefined ? (options?.validate ?? false) : options.validate,
    explicitType: options?.type,
    schema: options?.schema,
  });
}
