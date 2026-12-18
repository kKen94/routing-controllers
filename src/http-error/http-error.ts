import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';
import type { ProblemDetails } from '../interfaces/problem-details.interface.js';
import { problemDetails } from '../utils/problem-details.util.js';
import { isSharedInstance, nameSharedClass } from '../utils/shared-class.util.js';

/**
 * An error with the status code of its response. Throw it, or one of its subclasses, from an action or a middleware:
 * the default error handler answers with its status, from 400 to 599, and with its problem details, or its message as
 * text. Its other fields stay on the server: a subclass that sends more defines a `toJSON()`, whose result is then the
 * whole JSON body. HttpError declares none, so that the `toJSON()` of a subclass may return any type, and needs no
 * `override`.
 */
export class HttpError extends Error {
  static {
    nameSharedClass(this, 'http-error');
  }

  /**
   * Also recognizes the errors of the other build of the library, and the instances of their subclasses: an
   * application may load both the ESM and the CommonJS build, and the server of one must answer with the status of an
   * error that the other made. A subclass that the application declares gets the plain check.
   */
  static override [Symbol.hasInstance](value: unknown): boolean {
    return isSharedInstance(this, value);
  }

  /**
   * The status code of the response: from 400 to 599. The default error handler answers any other code with a 500,
   * as a fault of the server.
   */
  httpCode: number;

  /**
   * The headers of the error response, from the `headers` option, such as the `WWW-Authenticate` of a 401.
   */
  headers?: Record<string, string>;

  constructor(httpCode: number, message?: string, options?: HttpErrorOptions) {
    // @OnUndefined() and @OnNull() create their error class with the action as the only argument, which is no message.
    super(typeof message === 'string' ? message : undefined, options);
    this.httpCode = httpCode;
    const headers: unknown = options?.headers;
    if (typeof headers === 'object' && headers !== null) this.headers = { ...headers };
    // The classes of the library name themselves on their prototype. A subclass that the application declares without
    // a name takes the name of its class, as in 0.x, rather than the 'Error' of Error.prototype.
    if (this.name === 'Error') {
      Object.defineProperty(this, 'name', { value: new.target.name, writable: true, configurable: true });
    }
  }

  /**
   * The problem details of RFC 9457 that the JSON error response carries unless the class defines a `toJSON()`: the
   * type 'about:blank', the reason phrase of the status as the title, the status, the message as the detail, and the
   * name. The `toJSON()` of a subclass that sends more builds on them, as
   * `{ ...this.toProblemDetails(), orderId: this.orderId }`; one that declares a type of problem of its own sets `type`
   * to a URI that documents it, and `title` to its summary.
   */
  toProblemDetails(): ProblemDetails {
    return problemDetails(this.httpCode, this.name, this.message);
  }
}
