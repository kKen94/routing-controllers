import { responseHandlerDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Sets Redirect header with given value to the response.
 * Must be applied on a controller action.
 */
export function Redirect(url: string): MethodDecorator {
  return responseHandlerDecorator('@Redirect()', { type: 'redirect', value: url });
}
