import { responseHandlerDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Sets response header.
 * Must be applied on a controller action.
 */
export function Header(name: string, value: string): MethodDecorator {
  return responseHandlerDecorator('@Header()', { type: 'header', value: name, secondaryValue: value });
}
