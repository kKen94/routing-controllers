/**
 * Checks the modules and the options of the body parsers that the application gives to the Express driver, so that a
 * JavaScript caller with the options of earlier versions, such as `cors: true`, gets the fix at startup.
 */
export function checkExpressDriverOptions(options: { cors?: unknown; multer?: unknown; bodyParser?: unknown }): void {
  const { cors, multer, bodyParser } = options;
  if (cors !== undefined && typeof cors !== 'function') {
    throw new TypeError(
      "The cors option takes a middleware, such as cors() from the cors package: import cors from 'cors', then " +
        '{ cors: cors() } or { cors: cors(corsOptions) }.',
    );
  }
  if (multer !== undefined && typeof multer !== 'function') {
    throw new TypeError("The multer option takes multer itself: import multer from 'multer', then { multer }.");
  }
  if (bodyParser !== undefined && !isBodyParserOptions(bodyParser)) {
    throw new TypeError(
      'The bodyParser option takes the options of express.json() and of express.text(), such as ' +
        "{ json: { limit: '1mb' }, text: { limit: '1mb' } }.",
    );
  }
}

/**
 * Whether a value holds only the options of express.json() and of express.text(), each an object: a caller who gives
 * the options of one parser directly, such as `{ limit: '1mb' }`, would have them ignored.
 */
function isBodyParserOptions(value: unknown): boolean {
  return (
    isOptions(value) &&
    Object.entries(value).every(
      ([name, options]) => (name === 'json' || name === 'text') && (options === undefined || isOptions(options)),
    )
  );
}

function isOptions(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
