import type { bodyParser } from '@koa/bodyparser';
import type { Middleware } from 'koa';
import type { RoutingControllersOptions } from '../../interfaces/routing-controllers-options.interface.js';

/**
 * A file field of an upload, as the `fields()` of @koa/multer takes it.
 */
export interface KoaUploadField {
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
 * The default export of @koa/multer, which the Koa driver calls with the `options` of the upload decorators of an
 * action. Typed by the part of its API the driver uses, so that its types are not needed.
 */
export type KoaMulter = (options?: never) => {
  /**
   * The middleware that reads the files of the given fields from a multipart body, and refuses the files of any other
   * field.
   */
  fields(fields: readonly KoaUploadField[]): Middleware;
};

/**
 * The options of @koa/bodyparser, which the Koa driver parses the bodies with, for every action that reads the body.
 * By default it parses JSON bodies up to 1mb (`jsonLimit`) and forms up to 56kb (`formLimit`), and text up to 1mb
 * (`textLimit`) where `enableTypes` adds it, and answers a larger body with a 413. The `options` of the body decorators
 * of an action apply over them, and a JSON action parses JSON only unless its own options enable other types. The
 * actions that read the body only with `@RawBody()` read it up to `jsonLimit`, whatever its media type.
 */
export type KoaBodyParserOptions = NonNullable<Parameters<typeof bodyParser>[0]>;

/**
 * Options of the Koa server: the options of routing-controllers, plus the modules the Koa driver does not load by
 * itself, so that only the application installs and imports them.
 */
export interface KoaServerOptions extends RoutingControllersOptions {
  /**
   * A CORS middleware, such as `cors()` from @koa/cors, registered before every route and middleware.
   */
  cors?: Middleware;

  /**
   * @koa/multer, for the actions with `@UploadedFile()` or `@UploadedFiles()`: `import multer from '@koa/multer'`,
   * then `{ multer }`. An action with uploads stops the server at startup without it.
   */
  multer?: KoaMulter;

  /**
   * The options of @koa/bodyparser for every action, such as `{ jsonLimit: '2mb' }`.
   */
  bodyParser?: KoaBodyParserOptions;
}
