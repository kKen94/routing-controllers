import { responseHandlerDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Sets the Content-Type of the successful responses of an action. Their results go out as JSON when it is a JSON type,
 * and as they are otherwise. It says nothing of the requests nor of the errors of a `@JsonController()`, which stay
 * JSON.
 * Must be applied on a controller action.
 */
export function ContentType(contentType: string): MethodDecorator {
  return responseHandlerDecorator('@ContentType()', { type: 'content-type', value: contentType });
}
