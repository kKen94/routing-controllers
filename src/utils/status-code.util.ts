/**
 * Tells whether a value is an HTTP status code the frameworks accept: an integer from 100 to 999. Express 5 throws
 * on any other value, so a code is checked before it reaches the response.
 */
export function isStatusCode(code: unknown): code is number {
  return typeof code === 'number' && Number.isInteger(code) && code >= 100 && code <= 999;
}

/**
 * Tells whether a value is the status of an error response: an integer from 400 to 599, the client and server errors.
 * Any other status, such as a 200 or a 302, would send an error as a success or as a redirect.
 */
export function isErrorStatus(code: unknown): code is number {
  return typeof code === 'number' && Number.isInteger(code) && code >= 400 && code <= 599;
}
