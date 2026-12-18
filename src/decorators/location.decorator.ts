import { responseHandlerDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Sets Location header with given value to the response.
 * Must be applied on a controller action.
 */
export function Location(url: string): MethodDecorator {
  return responseHandlerDecorator('@Location()', { type: 'location', value: url });
}
