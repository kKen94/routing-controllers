import type { ClassTransformOptions } from '@kken94/class-transformer';
import { responseHandlerDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Options to be set to class-transformer for the result of the response.
 */
export function ResponseClassTransformOptions(options: ClassTransformOptions): MethodDecorator {
  return responseHandlerDecorator('@ResponseClassTransformOptions()', {
    type: 'response-class-transform-options',
    value: options,
  });
}
