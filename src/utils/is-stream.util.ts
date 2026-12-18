import { Stream } from 'node:stream';

/**
 * Tells whether a value is a stream an action can return, as Koa tells it, so that both drivers send the same results
 * as streams: a Node.js stream, a web ReadableStream, or a readable stream of another library with the methods and
 * fields of a Node.js Readable, such as one of readable-stream 4. Another object with a pipe() method, such as an RxJS
 * Observable, is not a stream, and goes out as JSON.
 */
export function isStream(value: unknown): value is NodeJS.ReadableStream | ReadableStream {
  if (typeof value !== 'object' || value === null) return false;
  if (value instanceof Stream || value instanceof ReadableStream) return true;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.readable === true &&
    typeof candidate.pipe === 'function' &&
    typeof candidate.read === 'function' &&
    typeof candidate.readableObjectMode === 'boolean' &&
    typeof candidate.destroy === 'function' &&
    typeof candidate.destroyed === 'boolean'
  );
}
