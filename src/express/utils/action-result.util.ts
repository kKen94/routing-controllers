import { Readable } from 'node:stream';
import type { NextFunction, Response } from 'express';
import type { Action } from '../../interfaces/action.interface.js';
import type { ActionMetadata } from '../../metadata/action-metadata.js';
import { isStream } from '../../utils/is-stream.util.js';
import { redirectTarget } from '../../utils/redirect.util.js';
import { resultStatus } from '../../utils/result-status.util.js';

/**
 * Sends the result of an action on its Express response, as `transformResult` gave it, with the status and the
 * headers of the action. `onError` takes the failures that come once the action has returned: those of the rendering
 * of a template, and those of a stream, which it answers before the first byte, and reports after it.
 */
export function sendActionResult(
  result: unknown,
  action: ActionMetadata,
  options: Action,
  onError: (error: unknown) => void,
): void {
  const response = options.response as Response;
  const next = options.next as NextFunction;

  const status = resultStatus(result, action, options);
  if (status !== undefined) response.status(status);
  for (const [name, value] of Object.entries(action.headers)) response.header(name, value);

  if (action.redirect) {
    // The status is the one of the redirect, which resultStatus always gives.
    response.redirect(response.statusCode, redirectTarget(action.redirect, result));
    next();
  } else if (action.renderedTemplate) {
    render(action.renderedTemplate, result, options, onError);
  } else if (result instanceof Uint8Array) {
    // binary data, a Buffer or another typed array
    setBinaryType(response);
    response.end(Buffer.isBuffer(result) ? result : Buffer.from(result));
  } else if (isStream(result)) {
    setBinaryType(response);
    sendStream(result, response, onError);
  } else {
    sendBody(result, action, response);
    next();
  }
}

/**
 * Sends a result that is neither a page, nor binary data, nor a stream: JSON for a JSON action, null included, as
 * Express sends it otherwise. `undefined`, and `null` on the other actions, give an empty body.
 */
function sendBody(result: unknown, action: ActionMetadata, response: Response): void {
  if (result === undefined || (result === null && !action.isJsonTyped)) {
    response.send();
  } else if (action.isJsonTyped) {
    response.json(result);
  } else {
    response.send(result);
  }
}

/**
 * Labels binary data and streams as `application/octet-stream`, as Koa does, unless the action or a middleware set
 * their type: a browser would otherwise guess the type of the bytes, and could take bytes that a user stored for HTML.
 */
function setBinaryType(response: Response): void {
  if (response.get('Content-Type') === undefined) response.type('application/octet-stream');
}

/**
 * Renders the template of `@Render()` with the values that the action returned, and sends the page, an empty one
 * included: a page that is never sent would leave the request open.
 */
function render(template: string, result: unknown, options: Action, onError: (error: unknown) => void): void {
  const response = options.response as Response;
  const next = options.next as NextFunction;
  const renderOptions = result instanceof Object ? result : {};
  response.render(template, renderOptions, (error: Error | null, html: string | undefined) => {
    if (error) {
      onError(error);
      return;
    }
    response.send(html);
    next();
  });
}

/**
 * Sends a stream. Its error goes to `onError`, which answers it as any error of the action before the first byte;
 * after it, the response cannot change anymore: the error handler reports the error to `onLateError`, and closes the
 * response, so that the client sees a failure rather than a short body. A client that leaves stops the stream.
 */
function sendStream(
  result: NodeJS.ReadableStream | ReadableStream,
  response: Response,
  onError: (error: unknown) => void,
): void {
  const source = readableOf(result);
  source.once('error', (error: unknown) => {
    source.unpipe(response);
    onError(error);
  });
  response.once('close', () => {
    if (!source.destroyed) source.destroy();
  });
  source.pipe(response);
}

/**
 * The Readable to pipe for a stream result. A web stream is converted. Any other object with pipe() that is not a
 * Readable, such as a stream of the legacy Stream API, which has neither destroy() nor unpipe(), is wrapped in one, so
 * that its failure and a client that leaves are handled as for any Readable; the source is destroyed with the wrapper
 * when it can be.
 */
function readableOf(result: NodeJS.ReadableStream | ReadableStream): Readable {
  if (result instanceof ReadableStream) return Readable.fromWeb(result);
  if (result instanceof Readable) return result;
  const original: NodeJS.ReadableStream & { destroy?: () => void } = result;
  const wrapper = new Readable().wrap(original);
  wrapper.once('close', () => original.destroy?.());
  return wrapper;
}
