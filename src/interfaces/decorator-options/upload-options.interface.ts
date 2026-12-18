/**
 * Upload decorator parameters.
 */
export interface UploadOptions {
  /**
   * If set to true then uploaded file become required.
   * If user performs a request and file is not in a request then routing-controllers will throw an error.
   */
  required?: boolean;

  /**
   * The options of multer on Express, or of @koa/multer on Koa, such as `storage` and `limits`. The options of the
   * upload parameters of an action are merged, in the order of the parameters. Uploads have default `limits`: 10 MiB
   * per file, 10 files per `@UploadedFiles()` parameter, 100 fields that are not files, as many parts as files and
   * fields, field names nested 5 levels deep at most (`fieldNestingDepth`) and array indexes in field names up to 100
   * (`fieldArrayIndexLimit`). Each limit set here replaces its default; Infinity lifts it. `limits` given as a
   * function of the request gets the defaults on what it returns.
   */
  options?: object;
}
