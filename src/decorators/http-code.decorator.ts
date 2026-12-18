import { responseHandlerDecorator } from '../utils/metadata-decorators.util.js';
import { isStatusCode } from '../utils/status-code.util.js';

/**
 * Sets response HTTP status code.
 * Http code will be set only when controller action is successful.
 * In the case if controller action rejects or throws an exception http code won't be applied.
 * Must be applied on a controller action.
 */
export function HttpCode(code: number): MethodDecorator {
  // Express 5 throws on any other code when the response is sent, so a typo fails at startup instead.
  if (!isStatusCode(code)) {
    throw new TypeError(`@HttpCode() needs an integer status code from 100 to 999, not ${String(code)}.`);
  }
  return responseHandlerDecorator('@HttpCode()', { type: 'success-code', value: code });
}
