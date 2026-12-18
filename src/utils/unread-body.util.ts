import type { IncomingMessage } from 'node:http';

/**
 * Whether a request has a body that nothing has read. A body parser reads the whole body of the media types that it
 * takes, and leaves the others as they came, as do the middlewares that parse a body. A request whose
 * `Content-Length` is 0, such as a POST without a body, has nothing to read.
 */
export function hasUnreadBody(request: IncomingMessage): boolean {
  const length = request.headers['content-length'];
  const hasBody = request.headers['transfer-encoding'] !== undefined || (length !== undefined && Number(length) > 0);
  return hasBody && !request.readableEnded;
}
