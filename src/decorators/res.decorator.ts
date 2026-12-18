import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects a Response object to the controller action parameter.
 * Must be applied on a controller action parameter.
 */
export function Res(): ParamDecorator {
  return paramDecorator('@Res()', {
    type: 'response',
    parse: false,
    required: false,
  });
}
