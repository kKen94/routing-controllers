/**
 * The JSON body of an error response: a problem details object of RFC 9457, which the default error handler sends as
 * `application/problem+json`. Its members are those of the RFC, but `instance`, which would quote the request, and the
 * extension members of routing-controllers: `name`, `errors` and `paramName` for the errors of a parameter, and `stack`
 * in development mode.
 */
export interface ProblemDetails {
  /**
   * A URI that identifies the type of the problem: 'about:blank', the problem that the status alone describes, unless
   * the class of the error declares another.
   */
  type: string;

  /**
   * The reason phrase of the status, such as 'Not Found', for a status that has a registered one.
   */
  title?: string;

  /**
   * The status of the response.
   */
  status: number;

  /**
   * The message of the error, for the client: it never quotes the request.
   */
  detail?: string;

  /**
   * The name of the error, such as 'NotFoundError'.
   */
  name: string;

  /**
   * The other members, such as the `errors` and the `paramName` of a `ParamValidationError`.
   */
  [member: string]: unknown;
}
