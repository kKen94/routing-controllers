import { HttpError } from '../../http-error/http-error.js';
import { MethodNotAllowedError } from '../../http-error/method-not-allowed-error.js';
import { NotFoundError } from '../../http-error/not-found-error.js';
import { jsonWithBigInts } from '../../utils/json-with-big-ints.util.js';

/**
 * The error of a response that Koa leaves without a body, as the other errors of the server would answer it: a 404
 * for a request that no route matched, and the 405 or the 501 of `allowedMethods()`, with its Allow header, for a
 * method that the matched routes, or the router, do not take. Their messages are the reason phrases that Koa would
 * send as text, so that the problem details have no detail beyond their title. Undefined for any other status. Koa
 * gives undefined for a missing header.
 */
export function unmatchedRequestError(status: number, allow: unknown): HttpError | undefined {
  const headers: Record<string, string> = typeof allow === 'string' ? { Allow: allow } : {};
  switch (status) {
    case 404:
      return new NotFoundError('Not Found');
    case 405:
      return new MethodNotAllowedError('Method Not Allowed', { headers });
    case 501:
      return new HttpError(501, 'Not Implemented', { headers });
    default:
      return undefined;
  }
}

/**
 * A Content-Type with the UTF-8 charset, in which both drivers write the body of an error, as Express marks it:
 * any other charset is replaced.
 */
export function utf8ContentType(contentType: string): string {
  const withoutCharset = contentType.replace(/;\s*charset\s*=\s*(?:"[^"]*"|[^;]*)/gi, '').trim();
  return `${withoutCharset}; charset=utf-8`;
}

/**
 * The JSON text of an error body, or undefined when JSON cannot write it, as a body with a cycle: Koa would fail on it
 * once the error handling is over. JSON gives no text for undefined, which is an empty body.
 */
export function jsonText(body: unknown): string | undefined {
  try {
    return jsonWithBigInts(body) ?? '';
  } catch {
    return undefined;
  }
}
