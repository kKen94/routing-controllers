import type { Action } from './action.interface.js';
import type { ErrorResponse } from './error-response.interface.js';

/**
 * Shapes the responses of the default error handler. It receives the error, the request, and the response that the
 * default error handler would send, whose body has only what is safe to send; the response it returns is sent
 * instead. It runs for every error that the default error handler answers, so it is also the place to log them. When
 * it throws, or returns no valid response (an object with a status from 400 to 599, and its headers, if any, in an
 * object), the default one is sent. A formatter that changes the status of a problem details body changes its `status`
 * member too, which RFC 9457 requires to be the status of the response.
 */
export type ErrorFormatter = (error: unknown, action: Action, response: ErrorResponse) => ErrorResponse;
