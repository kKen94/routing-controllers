import type { ActionType } from '../interfaces/action-type.type.js';

/**
 * The route method of the router of a framework for an action type, such as `get` or `post`.
 *
 * @param name - The name of the router, for the error of a type that it has no method for.
 */
export function routeMethodOf(router: object, type: ActionType, name: string): (...args: never) => unknown {
  const method: unknown = Reflect.get(router, type.toLowerCase());
  if (typeof method !== 'function') throw new TypeError(`${name} has no route method for ${type} actions.`);
  return method as (...args: never) => unknown;
}
