# Middlewares and interceptors

How to run code before and after the actions, for all of them or for one, how to change what they return, and in which
order the steps of a request run. For middlewares that receive errors, see [Errors](errors.md#error-middlewares).

## Global middlewares

A global middleware is a class decorated with `@Middleware()`, listed in the `middlewares` option. `type: 'before'`
middlewares run before the routes, `type: 'after'` ones after the action has answered:

```typescript
import type { NextFunction, Request, Response } from 'express';
import { Middleware } from '@kken94/routing-controllers';
import type { ExpressMiddlewareInterface } from '@kken94/routing-controllers/express';

@Middleware({ type: 'before' })
export class RequestLogger implements ExpressMiddlewareInterface {
  use(request: Request, response: Response, next: NextFunction): void {
    // The path, not the URL: a query string can carry a token.
    console.log(request.method, request.path);
    next();
  }
}
```

```typescript
import type { Context, Next } from 'koa';
import { Middleware } from '@kken94/routing-controllers';
import type { KoaMiddlewareInterface } from '@kken94/routing-controllers/koa';

@Middleware({ type: 'before' })
export class Timing implements KoaMiddlewareInterface {
  async use(context: Context, next: Next): Promise<void> {
    const start = performance.now();
    await next();
    context.set('Server-Timing', `total;dur=${(performance.now() - start).toFixed(1)}`);
  }
}
```

An `after` middleware reads the body of the response, to log or to audit it, with `getResponseBody()` on Express, where
the response is already out, and in `context.body` on Koa:

```typescript
import type { NextFunction, Request, Response } from 'express';
import { Middleware } from '@kken94/routing-controllers';
import { type ExpressMiddlewareInterface, getResponseBody } from '@kken94/routing-controllers/express';

@Middleware({ type: 'after' })
export class ResponseLogger implements ExpressMiddlewareInterface {
  use(request: Request, response: Response, next: NextFunction): void {
    logger.info(request.path, response.statusCode, getResponseBody(response));
    next();
  }
}
```

`getResponseBody()` gives the value that was sent, before it became text: the result of the action after the
interceptors and class-transformer, the page of `@Render()`, or the `Buffer` of binary data. It is the value itself, not
a copy, and a response without a body, that of a HEAD request, a 204 or a 304, has it too. It is undefined for a stream,
for an async iterable, for a redirect, for a result that is `undefined`, and for a response that the action, or the
application, sent itself. A body can hold personal data: keep in the logs only what you need of it.

No `after` middleware runs for an error. To read the bodies of the errors too, as the `errorFormatter` made them, call
`getResponseBody()` when the response emits `finish`, in a `response.once('finish', ...)` of a `before` middleware.

Middlewares of one type run by descending `priority`, then in the order of the list. With a `routePrefix`, they run for
the paths under it only: what the other paths need too, such as a request log, goes to the application itself, with
`app.use()` before `useExpressServer()` or `useKoaServer()`.

A middleware that throws, or returns a rejected promise, passes its error on once, to the [error handling](errors.md),
on both drivers: an `UnauthorizedError` of an authentication middleware is answered as a 401. On Express, an `HttpError`
passed to `next` goes the same way; other errors passed to `next` go on to the error middlewares as they are.

## Middlewares of controllers and actions

`@UseBefore()` and `@UseAfter()` attach middlewares to a controller or an action. They take middleware classes, which
need no `@Middleware()` and no listing, or plain middleware functions:

```typescript
import type { NextFunction, Request, Response } from 'express';
import { Get, JsonController, UseBefore } from '@kken94/routing-controllers';

function noStore(request: Request, response: Response, next: NextFunction): void {
  response.set('Cache-Control', 'no-store');
  next();
}

@JsonController('/reports')
@UseBefore(noStore)
export class ReportController {
  @Get('/')
  @UseBefore(AuditMiddleware)
  list() {
    return reports.list();
  }
}
```

The middlewares of the controller run before those of the action. All of them run after the global `before` middlewares,
and take no priority: that of `@Middleware()` orders the global middlewares alone
([The order of a request](#the-order-of-a-request)).

Write `use()` as a method of the class. In a field that holds a function, as `use = () => { ... }`, the server would not
find it: such a class, global or not, stops the server at startup, and so does an interceptor whose `intercept` is a
field.

## The order of a request

Each request to an action goes through these steps, on both drivers:

1. the global `before` middlewares;
2. the body parser, for the actions that read the body;
3. the authorization check, for the actions with `@Authorized()`;
4. the uploads, for the actions with `@UploadedFile()` or `@UploadedFiles()`;
5. the `@UseBefore()` middlewares, of the controller then of the action;
6. the action, with its parameters, then the [interceptors](#interceptors): a JSON action that parses the body first
   answers a body that nothing read, of a media type that it does not take, with a 415;
7. the `@UseAfter()` middlewares, then the global `after` middlewares.

An error of an earlier step skips the last one, on both drivers. On Express, the last step comes when the response is
out, and for a stream or an async iterable once it was sent whole: it does not run when the stream fails, nor when the
client leaves. On Koa, it comes before the body goes out, and `context.body` holds what Koa will send, such as the
stream, or that of the values of an async iterable, whose first one is there.

A request that fails the authorization check never reaches the middlewares of the action, nor its uploads. A middleware
that sets `request.user` for the `authorizationChecker` must therefore be a global `before` middleware, or its work must
move into the checker: a `@UseBefore()` middleware runs too late.

After the last step, the request ends: the middlewares that the application adds after routing-controllers, such as a
404 handler, see only the requests that no action answered
([typestack/routing-controllers#1356](https://github.com/typestack/routing-controllers/issues/1356),
[typestack/routing-controllers#1510](https://github.com/typestack/routing-controllers/issues/1510)). Global `after`
middlewares also run for the requests that no action answers, before they go on.

## Interceptors

An interceptor receives the result of an action and returns the result to send, or a promise of it:

```typescript
import type { Action, InterceptorInterface } from '@kken94/routing-controllers';
import { Interceptor } from '@kken94/routing-controllers';

@Interceptor()
export class FlushInterceptor implements InterceptorInterface {
  async intercept(action: Action, content: unknown) {
    // What the action changed is in the database before the response goes out.
    await unitOfWork.flush();
    return content;
  }
}
```

An async iterable reaches the interceptors as the action returned it, before its first value: an interceptor that
changes the values returns another iterable, which reads them.

Global interceptors are listed in the `interceptors` option and run for every action. `@UseInterceptor()` attaches
interceptors to a controller or an action: classes, or functions of the action and the result:

<!-- not compiled: an action, shown without its controller class -->

```typescript
@Get('/')
@UseInterceptor((action: Action, content: unknown) => (Array.isArray(content) ? content.slice(0, 100) : content))
list() {
  return posts.list(1);
}
```

All the interceptors of an action run in one order, by descending priority. The priority is 0 by default, and any finite
number: `@Interceptor({ priority })` gives it to a class, and the options of `@UseInterceptor()`, its last argument, to
the interceptors that it lists, in place of that of their class:

```typescript
import { JsonController, UseInterceptor } from '@kken94/routing-controllers';

@UseInterceptor(FlushInterceptor, { priority: 10 })
@JsonController('/orders')
export class OrderController {}
```

With equal priorities, the global interceptors run first, in the order of the list, then those of the controller, then
those of the action, each in the order that its `@UseInterceptor()` lists them. The lower of two `@UseInterceptor()` on
one class or method runs first. For example:

| Order | Interceptor                                                                                                                | Priority |
| ----- | -------------------------------------------------------------------------------------------------------------------------- | -------- |
| 1     | `@UseInterceptor(FlushInterceptor, { priority: 10 })` on the controller, or on the action                                  | 10       |
| 2     | a global one, whose class has `@Interceptor()`                                                                             | 0        |
| 3     | `@UseInterceptor(FilterInterceptor)` on the controller                                                                     | 0        |
| 4     | `@UseInterceptor(FilterInterceptor)` on the action                                                                         | 0        |
| 5     | a global one, whose class has `@Interceptor({ priority: -100 })`, such as an [envelope](errors.md#shaping-error-responses) | -100     |
