import { readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';

/**
 * The options of a request that sends a JSON body, as the clients of a JSON API send it.
 */
export function jsonRequest(body: unknown, method = 'POST'): RequestInit {
  return { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

/**
 * The options of a request that sends its JSON body in chunks: its headers tell that it has a body, and not its length.
 */
export function chunkedRequest(...chunks: string[]): RequestInit {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });
  return { method: 'POST', headers: { 'content-type': 'application/json' }, body, duplex: 'half' };
}

/**
 * Sends a request whose headers announce a body in chunks, and ends it without a byte. fetch sends an empty stream with
 * `Content-Length: 0`, as it sends no body.
 */
export function postWithoutBytes(url: string, contentType = 'application/json'): Promise<Response> {
  return new Promise((resolve, reject) => {
    const headers = { 'content-type': contentType, 'transfer-encoding': 'chunked' };
    const request = httpRequest(url, { method: 'POST', headers }, response => {
      readBytes(response).then(bytes => {
        resolve(new Response(new Uint8Array(bytes), { status: response.statusCode }));
      }, reject);
    });
    request.on('error', reject);
    request.end();
  });
}

/**
 * Reads the whole body of a message of Node.js, as a middleware or a platform that parses a request does.
 */
export async function readBytes(message: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of message) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/**
 * The text file of the test resources, as a file a client uploads.
 */
export function sampleFile(): Blob {
  return new Blob([readFileSync(join(__dirname, '../resources/sample-text-file.txt'), 'utf8')]);
}

/**
 * Settles with a value on a later turn of the event loop. The controllers of the tests answer asynchronously through
 * it, as a database would, without waiting for a clock: the tests stay fast and never depend on timing.
 */
export function later<T>(value: T): Promise<T> {
  return new Promise(resolve => setImmediate(() => resolve(value)));
}

/**
 * Rejects with a reason on a later turn of the event loop, as {@link later} resolves.
 */
export function laterRejected(reason: unknown): Promise<never> {
  return new Promise((_resolve, reject) =>
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the tests reject with values that are not errors on purpose, as some applications do.
    setImmediate(() => reject(reason)),
  );
}
