/**
 * The request that an action serves, as the checkers, the interceptors, the container, the custom parameter decorators
 * and the error hooks receive it: the objects of the framework, whose types the type parameters give. The drivers of
 * the library give Express's `Request` and `Response`, or Koa's `Request`, `Response` and `Context`. Without type
 * arguments they are `unknown`, so code that reads them says which framework it expects, as
 * `(action.request as Request).headers` does for Express.
 *
 * @typeParam Req - The type of the request object.
 * @typeParam Res - The type of the response object.
 * @typeParam Ctx - The type of the context, which Koa has.
 */
export interface Action<Req = unknown, Res = unknown, Ctx = unknown> {
  /**
   * The request object of the framework: Express's `Request`, or Koa's `Request`.
   */
  request: Req;

  /**
   * The response object of the framework: Express's `Response`, or Koa's `Response`.
   */
  response: Res;

  /**
   * The context of the request, on Koa only.
   */
  context?: Ctx;

  /**
   * "Next" function used to call next middleware: Express's, which takes an error, or Koa's, which takes nothing.
   */
  next?: (error?: unknown) => unknown;
}
