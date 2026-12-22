/**
 * Checks the modules and the options of the body parser that the application gives to the Koa driver, so that a
 * JavaScript caller with the options of earlier versions, such as `cors: true`, gets the fix at startup.
 */
export function checkKoaDriverOptions(options: { cors?: unknown; multer?: unknown; bodyParser?: unknown }): void {
  const { cors, multer, bodyParser } = options;
  if (cors !== undefined && typeof cors !== 'function') {
    throw new TypeError(
      "The cors option takes a middleware, such as cors() from @koa/cors: import cors from '@koa/cors', then " +
        '{ cors: cors() } or { cors: cors(corsOptions) }.',
    );
  }
  if (multer !== undefined && typeof multer !== 'function') {
    throw new TypeError(
      "The multer option takes @koa/multer itself: import multer from '@koa/multer', then { multer }.",
    );
  }
  if (
    bodyParser !== undefined &&
    (typeof bodyParser !== 'object' || bodyParser === null || Array.isArray(bodyParser))
  ) {
    throw new TypeError("The bodyParser option takes the options of @koa/bodyparser, such as { jsonLimit: '2mb' }.");
  }
}
