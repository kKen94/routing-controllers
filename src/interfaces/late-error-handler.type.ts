import type { Action } from './action.interface.js';

/**
 * Receives an error that comes once the response is under way, after its headers were sent, such as the failure of a
 * stream after its first byte on Express, of a middleware after the action answered, or of the clean-up of an async
 * iterable whose client left: it can no longer change the response, so the default error handler does not answer it,
 * and the `errorFormatter` never sees it. The place to log such errors. On Koa, a stream that fails is Koa's own: Koa
 * closes the connection and emits `error` on the application, which `app.on('error')` receives. What it returns is
 * ignored, and its own failure, thrown or as a rejected promise, is caught.
 */
export type LateErrorHandler = (error: unknown, action: Action) => void;
