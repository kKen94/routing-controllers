import type { ParamOptions } from '../interfaces/decorator-options/param-options.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects a request's route parameter value to the controller action parameter.
 * Must be applied on a controller action parameter.
 */
export function Param(name: string, options?: ParamOptions): ParamDecorator {
  return paramDecorator(`@Param('${name}')`, {
    type: 'param',
    name,
    parse: options?.parse ?? false,
    // A route without the parameter matches only when its path makes the parameter optional.
    required: options?.required ?? true,
    classTransform: options?.transform,
    validate: options?.validate,
    explicitType: options?.type,
    isArray: options?.isArray,
    schema: options?.schema,
  });
}
