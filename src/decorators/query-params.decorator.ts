import type { ObjectParamOptions } from '../interfaces/decorator-options/param-options.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects all request's query parameters to the controller action parameter.
 * Must be applied on a controller action parameter.
 */
export function QueryParams(options?: ObjectParamOptions): ParamDecorator {
  return paramDecorator('@QueryParams()', {
    type: 'queries',
    required: options?.required,
    classTransform: options?.transform,
    validate: options?.validate,
    explicitType: options?.type,
    schema: options?.schema,
  });
}
