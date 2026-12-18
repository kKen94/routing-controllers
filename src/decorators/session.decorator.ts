import type { ParamOptions } from '../interfaces/decorator-options/param-options.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects a Session object to the controller action parameter.
 * Must be applied on a controller action parameter.
 */
export function Session(options?: ParamOptions): ParamDecorator {
  return paramDecorator('@Session()', {
    type: 'session',
    // The session is the object of the session middleware, never a string to parse.
    parse: false,
    required: options?.required ?? true,
    classTransform: options?.transform,
    // A schema validates the value instead of class-validator.
    validate: options?.schema === undefined ? (options?.validate ?? false) : options.validate,
    explicitType: options?.type,
    schema: options?.schema,
  });
}
