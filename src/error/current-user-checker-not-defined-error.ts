import { InternalServerError } from '../http-error/internal-server-error.js';
import { nameErrorClass } from '../utils/error-class.util.js';

/**
 * Thrown when an action reads @CurrentUser() and the options have no currentUserChecker. The startup check of the
 * parameters reports it first, so a request meets it only through a driver that skips that check.
 */
export class CurrentUserCheckerNotDefinedError extends InternalServerError {
  static {
    nameErrorClass(this, 'CurrentUserCheckerNotDefinedError');
  }

  constructor() {
    super(
      '@CurrentUser() needs the currentUserChecker option, the function that gives the user of a request: pass it ' +
        'to the server factory with the controllers.',
    );
  }
}
