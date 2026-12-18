import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects currently authorized user.
 * Authorization logic must be defined in routing-controllers settings.
 */
export function CurrentUser(options?: { required?: boolean }): ParamDecorator {
  return paramDecorator('@CurrentUser()', {
    type: 'current-user',
    parse: false,
    required: options?.required,
  });
}
