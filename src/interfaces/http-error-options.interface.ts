/**
 * The options of the HTTP errors: the `cause` of `ErrorOptions`, and the headers of the error response.
 */
export interface HttpErrorOptions extends ErrorOptions {
  /**
   * The headers of the error response, such as the `WWW-Authenticate` of a 401, the `Allow` of a 405 or the
   * `Retry-After` of a 503. The default error handler sends them, but `Content-Type`, which the format of the response
   * gives, `Set-Cookie`, `Content-Length`, `Transfer-Encoding` and the other hop-by-hop headers.
   */
  headers?: Readonly<Record<string, string>>;
}
