import type { Action } from './action.interface.js';

/**
 * Special function used to check user authorization roles per request. It must return `true`, or a promise that
 * resolves to `true`, for the request to go on: any other value denies it, a user object, the string `'false'`, `1`
 * and an empty array included.
 */
export type AuthorizationChecker = (action: Action, roles: string[]) => Promise<boolean> | boolean;
