import type { ClassOrMethodDecorator } from '../interfaces/decorator-signatures.interface.js';
import { getMetadataArgsStorage } from '../metadata-builder/metadata-args-storage.js';
import { getDecoratedClassOrMethod } from '../utils/decorator.util.js';

/**
 * Marks controller action to have a special access.
 * Authorization logic must be defined in routing-controllers settings.
 *
 * @param roles The roles that the authorizationChecker of the options receives, after the roles of the controller.
 */
export function Authorized(roles?: string | readonly string[]): ClassOrMethodDecorator {
  return (target: unknown, key?: unknown, descriptor?: unknown): void => {
    getMetadataArgsStorage().responseHandlers.push({
      type: 'authorized',
      ...getDecoratedClassOrMethod('@Authorized()', target, key, descriptor),
      value: roles,
    });
  };
}
