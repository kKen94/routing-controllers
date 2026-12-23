import type { Response } from 'express';

/**
 * The property of a response that holds its body: under a registered symbol, so that the ES module and the CommonJS
 * build of the library read what each other keeps.
 */
const RESPONSE_BODY = Symbol.for('@kken94/routing-controllers.response-body.v2');

/**
 * Keeps the body that the driver sent on a response, for `getResponseBody`. The property is not enumerable: what prints
 * or copies a response leaves it out.
 */
export function keepResponseBody(response: Response, body: unknown): void {
  Object.defineProperty(response, RESPONSE_BODY, { value: body, configurable: true });
}

/**
 * The body that routing-controllers sent in a response, before it became text: the result of the action after the
 * interceptors and class-transformer, the page of `@Render()`, the `Buffer` of binary data, or the body of an error, as
 * the `errorFormatter` made it. It is undefined for a stream, a redirect and an empty body, and for a response that the
 * action or the application sent itself. Read it in an `after` middleware, or when the response emits `finish`, which
 * it does for the errors too.
 *
 * @param response The Express response, once it was sent.
 */
export function getResponseBody(response: Response): unknown {
  return Reflect.get(response, RESPONSE_BODY);
}
