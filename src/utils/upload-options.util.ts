import type { ParamMetadata } from '../metadata/param-metadata.js';

/**
 * The largest file an upload takes by default: 10 MiB.
 */
const DEFAULT_FILE_SIZE = 10 * 1024 * 1024;

/**
 * How many files an `@UploadedFiles()` parameter takes by default.
 */
const DEFAULT_FILES_PER_LIST = 10;

/**
 * How many fields that are not files an upload takes by default.
 */
const DEFAULT_FIELDS = 100;

/**
 * How deep the field names of an upload nest by default: `a[b][c]` has 2 levels.
 */
const DEFAULT_FIELD_NESTING_DEPTH = 5;

/**
 * The largest array index the field names of an upload take by default, as in `tags[100]`.
 */
const DEFAULT_FIELD_ARRAY_INDEX_LIMIT = 100;

/**
 * The limits of multer and of busboy, which multer passes on, as far as the defaults set them.
 */
interface UploadLimits {
  fileSize?: number;
  files?: number;
  fields?: number;
  parts?: number;
  fieldNestingDepth?: number;
  fieldArrayIndexLimit?: number;
}

/**
 * The `limits` of multer: an object, or a function of the request that returns one.
 */
type LimitsOption = UploadLimits | ((request: unknown) => UploadLimits | null | undefined);

/**
 * The multer options of an action with uploads: the `options` of its upload decorators, merged, with default limits
 * for what they leave unset. Without limits, busboy takes files of any size and number, and multer's default storage
 * keeps them in memory: one request could fill the memory of the process. A field name such as `tags[4294967294]`
 * would make an array of four billion places, which blocks the process when the application walks it. Each default can
 * be changed through the `limits` of the options, and lifted with Infinity; `limits` given as a function of the request
 * gets the defaults on what it returns.
 */
export function uploadOptions(params: readonly ParamMetadata[]): object {
  const merged = Object.assign({}, ...params.map(param => param.extraOptions as object | undefined)) as {
    limits?: LimitsOption;
  };
  const { limits } = merged;
  return {
    ...merged,
    limits:
      typeof limits === 'function'
        ? (request: unknown): UploadLimits => withDefaults(params, limits(request))
        : withDefaults(params, limits),
  };
}

/**
 * The file fields of an action with uploads, as the `fields()` of multer and of @koa/multer take them: one per upload
 * parameter, one file for an `@UploadedFile()`. A parameter without a name, which JavaScript can declare, has no field:
 * it receives no file, and a file sent for it is refused as one in a field that no parameter takes.
 */
export function uploadFields(params: readonly ParamMetadata[]): { name: string; maxCount?: number }[] {
  return params.flatMap(({ name, type }) => {
    if (name === undefined) return [];
    return [type === 'file' ? { name, maxCount: 1 } : { name }];
  });
}

/**
 * The limits of an upload, with the defaults for what they leave unset.
 */
function withDefaults(params: readonly ParamMetadata[], given: UploadLimits | null | undefined): UploadLimits {
  const limits = { ...given };
  // One file per @UploadedFile(): multer refuses a second one for its field anyway.
  const files =
    limits.files ?? params.reduce((count, param) => count + (param.type === 'file' ? 1 : DEFAULT_FILES_PER_LIST), 0);
  const fields = limits.fields ?? DEFAULT_FIELDS;
  return {
    ...limits,
    fileSize: limits.fileSize ?? DEFAULT_FILE_SIZE,
    files,
    fields,
    parts: limits.parts ?? files + fields,
    fieldNestingDepth: limits.fieldNestingDepth ?? DEFAULT_FIELD_NESTING_DEPTH,
    fieldArrayIndexLimit: limits.fieldArrayIndexLimit ?? DEFAULT_FIELD_ARRAY_INDEX_LIMIT,
  };
}
