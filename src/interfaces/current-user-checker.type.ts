import type { Action } from './action.interface.js';

/**
 * Special function used to get currently authorized user. It returns the user, or a promise of the user.
 */
export type CurrentUserChecker = (action: Action) => unknown;
