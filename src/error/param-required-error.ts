import { BadRequestError } from '../http-error/bad-request-error.js';
import type { ParamMetadata } from '../metadata/param-metadata.js';
import { nameErrorClass } from '../utils/error-class.util.js';
import { paramClause } from '../utils/param-clause.util.js';
import type { HttpErrorOptions } from '../interfaces/http-error-options.interface.js';

/**
 * Thrown when a required parameter is missing from a request.
 */
export class ParamRequiredError extends BadRequestError {
  static {
    nameErrorClass(this, 'ParamRequiredError');
  }

  constructor(param: ParamMetadata, options?: HttpErrorOptions) {
    // The message names the parameter, never the request: its URL can carry tokens.
    super(`${paramClause(param, 'required')}.`, options);
  }
}
