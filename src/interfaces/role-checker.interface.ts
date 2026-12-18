import { Action } from './action.interface';

export interface RoleChecker {
  check(action: Action): boolean | Promise<boolean>;
}
