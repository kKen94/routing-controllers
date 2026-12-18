import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects a Request object to the controller action parameter.
 * Must be applied on a controller action parameter.
 */
export function Req(): ParamDecorator {
  return paramDecorator('@Req()', {
    type: 'request',
    parse: false,
    required: false,
  });
}
