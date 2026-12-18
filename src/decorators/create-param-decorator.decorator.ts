import type { CustomParameterDecorator } from '../interfaces/custom-parameter-decorator.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Registers custom parameter decorator used in the controller actions.
 */
export function createParamDecorator(options: CustomParameterDecorator): ParamDecorator {
  return paramDecorator('A decorator made by createParamDecorator()', {
    type: 'custom-converter',
    parse: false,
    required: options.required,
    transform: options.value,
  });
}
