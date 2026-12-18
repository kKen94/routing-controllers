import { responseHandlerDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Sets response Content-Type.
 * Must be applied on a controller action.
 */
export function ContentType(contentType: string): MethodDecorator {
  return responseHandlerDecorator('@ContentType()', { type: 'content-type', value: contentType });
}
