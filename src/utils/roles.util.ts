import type { ResponseHandlerMetadata } from '../metadata/response-handler-metadata.js';

/**
 * The roles of an `@Authorized()` decorator, which takes one role or a list of them: none without the decorator.
 */
export function rolesOf(handler: ResponseHandlerMetadata | undefined): string[] {
  const roles = handler?.value as string | readonly string[] | undefined;
  if (roles === undefined) return [];
  return typeof roles === 'string' ? [roles] : [...roles];
}
