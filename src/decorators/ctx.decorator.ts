import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects a Koa's Context object to the controller action parameter.
 * Must be applied on a controller action parameter.
 */
export function Ctx(): ParamDecorator {
  return paramDecorator('@Ctx()', {
    type: 'context',
    parse: false,
    required: false,
  });
}
