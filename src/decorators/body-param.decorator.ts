import type { BodyParamOptions } from '../interfaces/decorator-options/body-param-options.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Takes partial data of the request body.
 * Must be applied on a controller action parameter.
 */
export function BodyParam(name: string, options?: BodyParamOptions): ParamDecorator {
  return paramDecorator(`@BodyParam('${name}')`, {
    type: 'body-param',
    name,
    parse: options?.parse ?? false,
    required: options?.required,
    classTransform: options?.transform,
    validate: options?.validate,
    explicitType: options?.type,
    isArray: options?.isArray,
    schema: options?.schema,
    extraOptions: options?.options,
  });
}
