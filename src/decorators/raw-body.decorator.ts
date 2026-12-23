import type { RawBodyOptions } from '../interfaces/decorator-options/raw-body-options.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects the bytes of the request body in a Buffer, whatever its media type: for a signature, which covers the bytes
 * that the client sent, or for a format that no parser reads. A request without a body gives an empty Buffer. Next to a
 * decorator that reads the parsed body, such as `@Body()`, the body is parsed too.
 */
export function RawBody(options?: RawBodyOptions): ParamDecorator {
  return paramDecorator('@RawBody()', {
    type: 'raw-body',
    required: options?.required,
    extraOptions: options?.options,
  });
}
