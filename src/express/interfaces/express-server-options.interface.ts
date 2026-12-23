import type express from 'express';
import type { RequestHandler } from 'express';
import type { RoutingControllersOptions } from '../../interfaces/routing-controllers-options.interface.js';

/**
 * A file field of an upload, as multer's `fields()` takes it.
 */
export interface ExpressUploadField {
  /**
   * The name of the field of the multipart body.
   */
  name: string;

  /**
   * The most files that the field takes, 1 for `@UploadedFile()`: a request with more gets a 400.
   */
  maxCount?: number;
}

/**
 * The default export of multer, which the Express driver calls with the `options` of the upload decorators of an
 * action. Typed by the part of its API the driver uses, so that its types are not needed.
 */
export type ExpressMulter = (options?: never) => {
  /**
   * The middleware that reads the files of the given fields from a multipart body, and refuses the files of any other
   * field.
   */
  fields(fields: readonly ExpressUploadField[]): RequestHandler;
};

/**
 * The options of the body parsers of the Express driver, for every action that reads the body: JSON actions parse it
 * with express.json(), the others with express.text(). Both accept bodies up to 100kb by default, and answer a larger
 * one with a 413. The `options` of the body decorators of an action apply over them.
 */
export interface ExpressBodyParserOptions {
  /**
   * The options of express.json(), such as `{ limit: '1mb' }`. By default it takes the JSON media types that the Koa
   * driver takes too, `application/json` and the others of @koa/bodyparser, such as `application/vnd.api+json`: its
   * `type` option replaces them. The actions that read the body only with `@RawBody()` read it with these options too,
   * such as the `limit`, whatever its media type.
   */
  json?: Parameters<typeof express.json>[0];

  /**
   * The options of express.text(), such as `{ limit: '1mb' }`.
   */
  text?: Parameters<typeof express.text>[0];
}

/**
 * Options of the Express server: the options of routing-controllers, plus the modules the Express driver does not
 * load by itself, so that only the application installs and imports them.
 */
export interface ExpressServerOptions extends RoutingControllersOptions {
  /**
   * A CORS middleware, such as `cors()` from the cors package, registered before every route and middleware.
   */
  cors?: RequestHandler;

  /**
   * multer, for the actions with `@UploadedFile()` or `@UploadedFiles()`: `import multer from 'multer'`, then
   * `{ multer }`. An action with uploads stops the server at startup without it.
   */
  multer?: ExpressMulter;

  /**
   * The options of the body parsers for every action, such as `{ json: { limit: '1mb' } }`.
   */
  bodyParser?: ExpressBodyParserOptions;
}
