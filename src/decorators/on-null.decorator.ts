import type { ClassConstructor } from '../interfaces/class-constructor.type.js';
import { responseHandlerDecorator } from '../utils/metadata-decorators.util.js';
import { isStatusCode } from '../utils/status-code.util.js';

/**
 * Used to set specific HTTP status code when result returned by a controller action is equal to null.
 * Must be applied on a controller action.
 */
export function OnNull(codeOrError: number | ClassConstructor<Error>): MethodDecorator {
  // Express 5 throws on an invalid code when the response is sent, so a typo fails at startup instead.
  if (typeof codeOrError !== 'function' && !isStatusCode(codeOrError)) {
    throw new TypeError(
      `@OnNull() needs an integer status code from 100 to 999 or an error class, not ${String(codeOrError)}.`,
    );
  }
  return responseHandlerDecorator('@OnNull()', { type: 'on-null', value: codeOrError });
}
