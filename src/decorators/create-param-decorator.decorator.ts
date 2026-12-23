import type { CustomParameterDecorator } from '../interfaces/custom-parameter-decorator.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Makes a parameter decorator whose value the application gives, from the request or, with `body: true`, from the
 * parsed body.
 */
export function createParamDecorator(options: CustomParameterDecorator): ParamDecorator {
  return paramDecorator('A decorator made by createParamDecorator()', {
    type: 'custom-converter',
    parse: false,
    required: options.required,
    body: options.body,
    transform: options.value,
  });
}
