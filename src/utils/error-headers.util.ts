import { validateHeaderName, validateHeaderValue } from 'node:http';

/**
 * The headers that frame the message, which the driver writes for each response: a value of an error or of an
 * errorFormatter would corrupt the response, or the connection.
 */
const FRAMING_HEADERS: ReadonlySet<string> = new Set([
  'connection',
  'content-length',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

/**
 * The headers that an HttpError does not send, besides those that frame the message: the media type, which the format
 * of the response gives; the cookies, which an error could copy from the response of another server; and the
 * authentication of proxies, which only concerns the next hop.
 */
const HTTP_ERROR_EXCLUDED: ReadonlySet<string> = new Set([
  'content-type',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
]);

/**
 * The headers that a client error which is not an HttpError sends, such as an error of http-errors with `expose: true`:
 * those that the status of a client error needs, and none that its library may have copied from elsewhere.
 */
const CLIENT_ERROR_HEADERS: ReadonlySet<string> = new Set(['allow', 'retry-after', 'www-authenticate']);

/**
 * The headers of an HttpError, from its `headers`, that its response may carry.
 */
export function httpErrorHeaders(headers: unknown): Record<string, string> {
  return headerRecord(headers, name => !FRAMING_HEADERS.has(name) && !HTTP_ERROR_EXCLUDED.has(name));
}

/**
 * The headers of a client error that is not an HttpError, from its `headers`, that its response may carry.
 */
export function clientErrorHeaders(headers: unknown): Record<string, string> {
  return headerRecord(headers, name => CLIENT_ERROR_HEADERS.has(name));
}

/**
 * The headers of an error response that the driver sets, in their order: all but those that frame the message and the
 * Content-Type, which the driver sets with the body.
 */
export function responseHeaders(headers: unknown): [string, string][] {
  return Object.entries(headerRecord(headers, name => !FRAMING_HEADERS.has(name) && name !== 'content-type'));
}

/**
 * The value of a header, by its name in any letter case, when it is a valid one.
 */
export function headerValue(headers: unknown, name: string): string | undefined {
  const lowerCase = name.toLowerCase();
  return Object.entries(headerRecord(headers, other => other === lowerCase)).at(-1)?.[1];
}

/**
 * Whether a value can be sent as a header: a string with no character that HTTP forbids, such as a line break.
 */
export function isHeaderValue(value: unknown): value is string {
  if (typeof value !== 'string' || value === '') return false;
  try {
    validateHeaderValue('x', value);
    return true;
  } catch {
    return false;
  }
}

/**
 * The headers of a value that holds them by name, which an error or an errorFormatter gives: those with a valid name
 * that `keep` takes by its lowercase form, and a value that is a valid string, or a number, which is written as one.
 * Anything else is left out, so that a header can never stop the response.
 */
function headerRecord(headers: unknown, keep: (lowerCaseName: string) => boolean): Record<string, string> {
  const record: Record<string, string> = {};
  if (typeof headers !== 'object' || headers === null || Array.isArray(headers)) return record;
  for (const [name, raw] of Object.entries(headers as Record<string, unknown>)) {
    const value = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : raw;
    if (isHeaderName(name) && keep(name.toLowerCase()) && isHeaderValue(value)) record[name] = value;
  }
  return record;
}

function isHeaderName(name: string): boolean {
  try {
    validateHeaderName(name);
    return true;
  } catch {
    return false;
  }
}
