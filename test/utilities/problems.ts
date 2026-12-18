/**
 * The reason phrases of RFC 9110 for the statuses of the tests, which the problem details of the error responses carry
 * as their title.
 */
const TITLES: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  406: 'Not Acceptable',
  409: 'Conflict',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  423: 'Locked',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  503: 'Service Unavailable',
};

/**
 * The statuses of the tests without a registered reason phrase: their problem details have no title.
 */
const UNTITLED: ReadonlySet<number> = new Set([418, 499, 509, 599]);

/**
 * The media type of the problem details, as both drivers send it.
 */
export const PROBLEM_JSON = 'application/problem+json; charset=utf-8';

/**
 * The problem details of an error response, as the default error handler sends them: the type 'about:blank', the
 * title of the status, the status, the detail when there is one, the name, then the other members.
 */
export function problem(
  status: number,
  name: string,
  detail?: string,
  members: Record<string, unknown> = {},
): Record<string, unknown> {
  const title = TITLES[status];
  if (title === undefined && !UNTITLED.has(status)) throw new Error(`Add the title of ${String(status)} to the tests.`);
  return {
    type: 'about:blank',
    ...(title === undefined ? {} : { title }),
    status,
    ...(detail === undefined ? {} : { detail }),
    name,
    ...members,
  };
}

/**
 * The generic 500 of a fault of the server, which says nothing about its cause.
 */
export const SERVER_ERROR = problem(500, 'InternalServerError');
