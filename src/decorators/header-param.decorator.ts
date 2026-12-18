import type { ParamOptions } from '../interfaces/decorator-options/param-options.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects a request's http header value to the controller action parameter.
 * Must be applied on a controller action parameter.
 */
export function HeaderParam(name: string, options?: ParamOptions): ParamDecorator {
  return paramDecorator(`@HeaderParam('${name}')`, {
    type: 'header',
    name,
    parse: options?.parse ?? false,
    required: options?.required,
    classTransform: options?.transform,
    validate: options?.validate,
    explicitType: options?.type,
    isArray: options?.isArray,
    schema: options?.schema,
  });
}
