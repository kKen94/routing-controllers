import { responseHandlerDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Specifies a template to be rendered by a controller action.
 * Must be applied on a controller action.
 */
export function Render(template: string): MethodDecorator {
  return responseHandlerDecorator('@Render()', { type: 'rendered-template', value: template });
}
