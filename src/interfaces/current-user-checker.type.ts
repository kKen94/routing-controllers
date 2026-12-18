import { Action } from './action.interface';

/**
 * Special function used to get currently authorized user.
 */
export type CurrentUserChecker = (action: Action) => Promise<any> | any;
