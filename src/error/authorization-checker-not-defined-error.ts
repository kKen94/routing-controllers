import { InternalServerError } from '../http-error/internal-server-error.js';
import { nameErrorClass } from '../utils/error-class.util.js';

/**
 * Thrown at startup when an action uses @Authorized() and the options have no authorizationChecker.
 */
export class AuthorizationCheckerNotDefinedError extends InternalServerError {
  static {
    nameErrorClass(this, 'AuthorizationCheckerNotDefinedError');
  }

  constructor() {
    super(
      '@Authorized() needs the authorizationChecker option, the function that decides who can run an action: ' +
        'pass it to the server factory with the controllers.',
    );
  }
}
