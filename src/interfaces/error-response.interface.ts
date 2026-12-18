/**
 * An error response before it is sent.
 */
export interface ErrorResponse {
  /**
   * The status code, from 400 to 599.
   */
  status: number;

  /**
   * The body. With a `Content-Type` in the headers, a string is sent as written and any other value as JSON. Without
   * one, JSON actions send it as JSON, a string as a JSON string, and so do the errors that no action answers when they
   * go out as JSON; the others send a string as text/plain and any other value as JSON.
   */
  body: unknown;

  /**
   * The headers of the response, such as the `WWW-Authenticate` of a 401, and its `Content-Type`, which gives the media
   * type of the body: the default response of a JSON error has `Content-Type: application/problem+json`.
   * `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` are always sent, and the headers that frame the
   * message, such as `Content-Length` and `Transfer-Encoding`, are the driver's: those given here are ignored.
   */
  headers?: Readonly<Record<string, string>>;
}
