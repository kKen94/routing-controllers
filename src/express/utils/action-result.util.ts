import { finished, Readable } from 'node:stream';
import type { NextFunction, Response } from 'express';
import type { Action } from '../../interfaces/action.interface.js';
import type { ActionMetadata } from '../../metadata/action-metadata.js';
import { isStream } from '../../utils/is-stream.util.js';
import { redirectTarget } from '../../utils/redirect.util.js';
import { resultStatus } from '../../utils/result-status.util.js';
import { keepResponseBody } from './response-body.util.js';

/**
 * The statuses whose response has no body.
 */
const BODILESS_STATUSES: ReadonlySet<number> = new Set([204, 205, 304]);

/**
 * Sends the result of an action on its Express response, as `transformResult` or `openValues` gave it, with the status
 * and the headers of the action, then lets the next steps run, such as the after middlewares. `onError` takes the
 * failures that come once the action has returned: those of the rendering of a template, and those of a stream, which
 * it answers before the first byte, and reports after it.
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
    const bytes = Buffer.isBuffer(result) ? result : Buffer.from(result);
    setBinaryType(response);
    response.end(bytes);
    keepResponseBody(response, bytes);
    next();
  } else if (isStream(result)) {
    setBinaryType(response);
    // `openValues` turned the web streams into Node.js ones.
    sendStream(result as NodeJS.ReadableStream, response, next, onError);
  } else {
    sendBody(result, action, response);
    next();
  }
}

/**
 * Sends a result that is neither a page, nor binary data, nor a stream: as JSON when the action answers JSON, null
 * included, as Express sends it otherwise. `undefined`, and `null` on the other actions, give an empty body. The result
 * is kept once it is out: one that JSON cannot write, such as an object with a cycle, is an error of the action.
 */
function sendBody(result: unknown, action: ActionMetadata, response: Response): void {
  if (result === undefined || (result === null && !action.isJsonTyped)) {
    response.send();
  } else if (action.isJsonTyped) {
    response.json(result);
  } else {
    response.send(result);
  }
  keepResponseBody(response, result);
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
    keepResponseBody(response, html);
    next();
  });
}

/**
 * Sends a stream, and calls `next` once the response went out whole. A stream that fails, or closes before its end,
 * gives its error to `onError`, which answers it as any error of the action before the first byte; after it, the
 * response cannot change anymore: the error handler reports the error to `onLateError`, and closes the response, so
 * that the client sees a failure rather than a short body. A client that leaves stops the stream. In both cases, `next`
 * is not called. A stream that no one reads, since the client had left before, the request is a HEAD or the status has
 * no body, is closed rather than read to its end: Node.js drops the bytes of such a response, and never tells that it
 * is done.
 */
function sendStream(
  result: NodeJS.ReadableStream,
  response: Response,
  next: NextFunction,
  onError: (error: unknown) => void,
): void {
  const source = readableOf(result);
  const finish = (): void => {
    next();
  };
  finished(source, { writable: false }, error => {
    if (!error) {
      // The pipe ends the response with the `end` of the stream, which one that closes right after its last byte never
      // emits.
      response.end();
      return;
    }
    // The stream was closed with its response.
    if (response.destroyed && error.code === 'ERR_STREAM_PREMATURE_CLOSE') return;
    source.unpipe(response);
    // The answer to the error finishes the response too.
    response.off('finish', finish);
    onError(error);
  });
  response.once('finish', finish);
  response.once('close', () => {
    source.destroy();
  });
  if (response.destroyed) {
    source.destroy();
  } else if (BODILESS_STATUSES.has(response.statusCode)) {
    // Without the headers that describe a body.
    response.send();
  } else if (response.req.method === 'HEAD') {
    response.end();
  } else {
    source.pipe(response);
  }
}

/**
 * The methods that a stream of another library may lack: those of the legacy Stream API have none.
 */
interface ForeignStreamMethods {
  pause?(): unknown;
  resume?(): unknown;
  destroy?(): unknown;
}

/**
 * The Readable to pipe for a stream result. A stream of another library, or of the legacy Stream API, which has neither
 * destroy() nor unpipe(), is read into one, so that its failure and a client that leaves are handled as for any
 * Readable; the source is destroyed with it when it can be. `Readable.wrap()` would lose the last bytes of a stream
 * that closes as soon as it ended, while the client still reads.
 */
function readableOf(result: NodeJS.ReadableStream): Readable {
  if (result instanceof Readable) return result;
  const original: Pick<NodeJS.ReadableStream, 'on'> & ForeignStreamMethods = result;
  const readable = new Readable({
    read: () => {
      original.resume?.();
    },
  });
  let isEnded = false;
  original.on('data', (chunk: unknown) => {
    if (!readable.push(chunk)) original.pause?.();
  });
  original.on('end', () => {
    isEnded = true;
    readable.push(null);
  });
  original.on('error', (error: Error) => {
    readable.destroy(error);
  });
  original.on('close', () => {
    if (!isEnded) readable.destroy();
  });
  readable.once('close', () => original.destroy?.());
  return readable;
}
