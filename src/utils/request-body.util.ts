import type { IncomingMessage } from 'node:http';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { nameOfAction } from './class-name.util.js';

/**
 * The request of Node.js. That of HTTP/2, which Koa can serve, has a stream.
 */
type NodeRequest = IncomingMessage & { stream?: { endAfterHeaders?: boolean } };

/**
 * Whether a request carries a body, as its headers tell. One whose `Content-Length` is 0, such as a POST without a
 * body, carries none. HTTP/2 has no `Transfer-Encoding`: a request without a length has a body unless its stream ended
 * with the headers.
 */
function hasBody(request: NodeRequest): boolean {
  const length = request.headers['content-length'];
  if (length !== undefined) return Number(length) > 0;
  return request.headers['transfer-encoding'] !== undefined || request.stream?.endAfterHeaders === false;
}

/**
 * Whether a request carries a body that nothing has read. A body parser reads the whole body of the media types that it
 * takes, and leaves the others as they came, as do the middlewares that parse a body.
 */
export function hasUnreadBody(request: IncomingMessage): boolean {
  return hasBody(request) && !request.readableEnded;
}

/**
 * The parsed body of a request, from the value that its parsers left. Undefined when the request carries no body, for
 * which a parser leaves `{}` or nothing, or one that no parser took; an empty object or list that was sent is a body.
 */
export function parsedBody(request: IncomingMessage, body: unknown, param: ParamMetadata): unknown {
  const wasRead = request.readableEnded && hasBody(request);
  if (wasRead && body === undefined) throw lostBodyError(param);
  return wasRead || !isEmptyObject(body) ? body : undefined;
}

/**
 * The bytes of the body of a request, from its `rawBody`: those that the body parser of the action kept, or that a
 * middleware or a platform which read the body before it left there, as bytes or as a text. Undefined when the body is
 * empty, or missing.
 */
export function rawBody(request: IncomingMessage & { rawBody?: unknown }, param: ParamMetadata): Buffer | undefined {
  const bytes = bytesOf(request.rawBody);
  if (bytes === undefined && hasBody(request)) throw lostBodyError(param);
  return bytes?.length === 0 ? undefined : bytes;
}

function bytesOf(value: unknown): Buffer | undefined {
  if (typeof value === 'string') return Buffer.from(value);
  return value instanceof Uint8Array ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : undefined;
}

function isEmptyObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null && Object.keys(value).length === 0;
}

/**
 * The error of an action whose body something read before it and kept nowhere: without it, the request would seem to
 * carry no body, so that a client would read that the body it sent is required, and a signature would be checked over
 * no bytes.
 */
function lostBodyError({ actionMetadata, decorator, type }: ParamMetadata): Error {
  const [missing, kept] =
    type === 'raw-body' ? ['bytes', 'the bytes as `rawBody`'] : ['parsed body', 'the parsed body as `body`'];
  return new Error(
    `${nameOfAction(actionMetadata)}: ${decorator} cannot read the body: a middleware read it before the action, and ` +
      `left no ${missing} on the request. Register that middleware after the routes, or for other paths, or make it ` +
      `leave ${kept}.`,
  );
}
