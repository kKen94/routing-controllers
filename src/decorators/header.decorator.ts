import { responseHandlerDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Sets a header of the successful responses of an action. `@Header('Content-Type', ...)` means the same as
 * `@ContentType()`.
 * Must be applied on a controller action.
 */
export function Header(name: string, value: string): MethodDecorator {
  return responseHandlerDecorator('@Header()', { type: 'header', value: name, secondaryValue: value });
}
