import type { UploadOptions } from '../interfaces/decorator-options/upload-options.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects all uploaded files to the controller action parameter.
 * Must be applied on a controller action parameter.
 */
export function UploadedFiles(name: string, options?: UploadOptions): ParamDecorator {
  return paramDecorator(`@UploadedFiles('${name}')`, {
    type: 'files',
    name,
    required: options?.required,
    extraOptions: options?.options,
  });
}
