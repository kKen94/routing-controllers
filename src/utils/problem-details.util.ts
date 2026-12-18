import { STATUS_CODES } from 'node:http';
import type { ProblemDetails } from '../interfaces/problem-details.interface.js';

/**
 * The media type of a problem details object, RFC 9457.
 */
export const PROBLEM_JSON = 'application/problem+json';

/**
 * The reason phrases of the registry of HTTP status codes where Node.js has another one: RFC 9110 renamed 413 and 422,
 * reserves 418 as unused, and 509 has none.
 */
const TITLES: ReadonlyMap<number, string | undefined> = new Map([
  [413, 'Content Too Large'],
  [418, undefined],
  [422, 'Unprocessable Content'],
  [509, undefined],
]);

/**
 * The registered reason phrase of a status, such as 'Not Found', which RFC 9457 makes the title of the problems of
 * type 'about:blank'; undefined for a status without one.
 */
export function statusTitle(status: number): string | undefined {
  return TITLES.has(status) ? TITLES.get(status) : STATUS_CODES[status];
}

/**
 * A problem details object of type 'about:blank': the status, its reason phrase as the title when it has one, the
 * detail when it says more than the title, and the name of the error.
 */
export function problemDetails(status: number, name: string, detail?: string): ProblemDetails {
  const title = statusTitle(status);
  return {
    type: 'about:blank',
    ...(title === undefined ? {} : { title }),
    status,
    ...(detail === undefined || detail === '' || detail === title ? {} : { detail }),
    name,
  };
}

/**
 * Whether a JSON body is an object, which RFC 9457 reads as a problem details object, all of whose members are
 * optional: a body of another JSON type, such as an array, goes out as application/json.
 */
export function isJsonObject(body: unknown): body is Record<string, unknown> {
  return typeof body === 'object' && body !== null && !Array.isArray(body);
}
