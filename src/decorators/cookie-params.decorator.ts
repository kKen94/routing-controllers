import type { ParamOptions } from '../interfaces/decorator-options/param-options.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects all request's cookies to the controller action parameter.
 * Must be applied on a controller action parameter.
 */
export function CookieParams(options?: Omit<ParamOptions, 'isArray'>): ParamDecorator {
  return paramDecorator('@CookieParams()', {
    type: 'cookies',
    parse: options?.parse,
    required: options?.required,
    classTransform: options?.transform,
    validate: options?.validate,
    explicitType: options?.type,
    schema: options?.schema,
  });
}
