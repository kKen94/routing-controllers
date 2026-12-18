import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The options of a request that sends a JSON body, as the clients of a JSON API send it.
 */
export function jsonRequest(body: unknown, method = 'POST'): RequestInit {
  return { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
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
