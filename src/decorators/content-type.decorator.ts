import { responseHandlerDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Sets the Content-Type of the successful responses of an action. Their results go out as JSON when it is a JSON type,
 * and as they are otherwise. It is also the format of the values of an async iterable: a JSON array, a JSON text on
 * each line for `application/x-ndjson`, a server-sent event for each value with `text/event-stream`, or the strings and
 * the bytes one after the other. It says nothing of the requests nor of the errors of a `@JsonController()`, which stay
 * JSON.
 * Must be applied on a controller action.
 */
export function ContentType(contentType: string): MethodDecorator {
  return responseHandlerDecorator('@ContentType()', { type: 'content-type', value: contentType });
}
