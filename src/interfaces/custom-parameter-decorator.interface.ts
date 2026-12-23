import type { Action } from './action.interface.js';

/**
 * What `createParamDecorator()` makes a parameter decorator from.
 */
export interface CustomParameterDecorator {
  /**
   * Whether `value` needs the parsed body, which it then receives as its second argument. The action parses its body as
   * one with `@Body()` does, with the same limits and errors.
   */
  body?: boolean;

  /**
   * Whether a request for which `value` gives undefined, null or an empty string is a 400.
   */
  required?: boolean;

  /**
   * Gives the value of the parameter from the action, which holds the request and the response, and with `body: true`
   * from the parsed body, neither converted nor validated: `{}` for a request without a body. It may return a promise.
   * The parameter receives the value as it is.
   */
  value: (action: Action, body?: unknown) => unknown;
}
