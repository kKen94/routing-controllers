# Errors

What a client gets when something fails, how to choose it, and how to log it. It also lists the errors of the library
and what stops a server when it starts. For the 400 of a class, see
[Validation errors](validation.md#validation-errors).

## HTTP errors

Throw an `HttpError` to answer with its status:

```typescript
import { Get, JsonController, NotFoundError, Param } from '@kken94/routing-controllers';

@JsonController('/users')
export class UserLookupController {
  @Get('/:id')
  async getOne(@Param('id') id: number) {
    const user = await users.find(id);
    if (user === undefined) throw new NotFoundError('There is no such user.');
    return user;
  }
}
```

| Class                       | Status     |
| --------------------------- | ---------- |
| `BadRequestError`           | 400        |
| `UnauthorizedError`         | 401        |
| `ForbiddenError`            | 403        |
| `NotFoundError`             | 404        |
| `MethodNotAllowedError`     | 405        |
| `NotAcceptableError`        | 406        |
| `PayloadTooLargeError`      | 413        |
| `UnsupportedMediaTypeError` | 415        |
| `UnprocessableEntityError`  | 422        |
| `InternalServerError`       | 500        |
| `HttpError`                 | 400 to 599 |

The status of an `HttpError` is the status of an error, from 400 to 599. One with another code, which would send the
error as a success, a redirect or an interim response, such as `new HttpError(200)`, gets a 500 instead.

Every constructor takes the message, optional, and its options last: `cause`, as in `ErrorOptions`, and `headers`, which
its response carries. A 405 says in `Allow` which methods the resource takes, as RFC 9110 requires, and a 401 says in
`WWW-Authenticate` how to authenticate:

```typescript
import { MethodNotAllowedError, UnauthorizedError } from '@kken94/routing-controllers';

export function refuseChange(): never {
  throw new MethodNotAllowedError('Orders are read-only.', { headers: { Allow: 'GET, HEAD' } });
}

export function refuseAnonymous(): never {
  throw new UnauthorizedError('A token is required.', { headers: { 'WWW-Authenticate': 'Bearer realm="api"' } });
}
```

An error never sets the headers that only the server may write: those that frame the message, such as `Content-Length`,
`Transfer-Encoding` and `Connection`, and `Content-Type`, `Set-Cookie`, `Proxy-Authenticate` and `Proxy-Authorization`.
A name or a value that is not valid in a header is left out too, and the error is still answered.

Errors of your own extend these classes:

```typescript
import { HttpError, type HttpErrorOptions } from '@kken94/routing-controllers';

export class OrderConflictError extends HttpError {
  readonly orderId: string;

  constructor(orderId: string, options?: HttpErrorOptions) {
    super(409, 'The order was changed by another request.', options);
    this.orderId = orderId;
  }

  toJSON() {
    return { ...this.toProblemDetails(), type: 'https://example.com/problems/order-conflict', orderId: this.orderId };
  }
}
```

They are plain subclasses: no `Object.setPrototypeOf` is needed, and `instanceof` works. A direct subclass of
`HttpError` that sets no name is named after its class; a subclass of another error class, such as `NotFoundError`,
keeps the name of that class unless it sets its own.

The library throws errors of its own, all exported from the root, so that `instanceof` tells them apart:

| Class                                 | Status | Thrown when                                                               |
| ------------------------------------- | ------ | ------------------------------------------------------------------------- |
| `ParamRequiredError`                  | 400    | A required parameter is missing.                                          |
| `ParamNormalizationError`             | 400    | A value cannot be converted to the type of its parameter.                 |
| `ParameterParseJsonError`             | 400    | A value read as JSON is not JSON.                                         |
| `ParamValidationError`                | 400    | A value fails its validation.                                             |
| `ParamSchemaError`                    | 400    | A value fails the Standard Schema validator of its `schema` option.       |
| `ParamDepthExceededError`             | 400    | A value is nested more than `maxDepth` levels deep.                       |
| `AuthorizationRequiredError`          | 401    | The checker denies an action without roles, or a required user is absent. |
| `AccessDeniedError`                   | 403    | The checker denies an action with roles.                                  |
| `AuthorizationCheckerNotDefinedError` | 500    | `@Authorized()` without `authorizationChecker`, at startup.               |
| `CurrentUserCheckerNotDefinedError`   | 500    | `@CurrentUser()` without `currentUserChecker`, on a request.              |
| `ResponseValidationError`             | 500    | A result that its `@ResponseSchema()` refuses, with `responseValidation`. |
| `ParamConfigurationError`             | none   | Parameters that cannot be handled, at startup.                            |

Those with a status extend the class of that status in the table above, such as `BadRequestError` for 400, but for
`ResponseValidationError`, which extends `Error`. `ParamConfigurationError` extends `TypeError`.

The errors at startup stop the server before it answers any request ([Startup errors](#startup-errors)). The startup
checks report a `@CurrentUser()` without `currentUserChecker` in a `ParamConfigurationError`, so that a request meets
`CurrentUserCheckerNotDefinedError` only when the checker was removed from the driver afterwards. A
`ResponseValidationError` is a fault of the server, which the client gets as the generic 500
([Validating responses](responses.md#validating-responses)).

## Error responses

The body of an error response is a problem details object of [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html),
sent as `application/problem+json`. An `HttpError` gives its status, the reason phrase of the status as the `title`, its
message as the `detail`, and its name:

```json
{
  "type": "about:blank",
  "title": "Not Found",
  "status": 404,
  "detail": "There is no such user.",
  "name": "NotFoundError"
}
```

The `type` is `about:blank`, the problem that the status itself describes, unless the class declares its own. The
`title` is left out for a status without a reason phrase, such as 418 or 499, and the `detail` when the message is empty
or repeats the title, as in `new NotFoundError('Not Found')`. `name` is a member that routing-controllers adds, as are
`errors` and `paramName` in the 400 of a parameter that is not valid
([Validation errors](validation.md#validation-errors)), and `stack` in [development mode](#development-mode). There is
no `instance`: an [errorFormatter](#shaping-error-responses) can add one.

The other fields of an error stay on the server. A class that sends more, or declares its own type of problem, defines a
`toJSON()`, as `OrderConflictError` above, and builds it on the problem details that `toProblemDetails()` gives: its
result is then the whole body. `HttpError` declares no `toJSON()`, so that yours may return any type and needs no
`override`. An object goes out as `application/problem+json`, anything else, such as a list, as `application/json`.

Anything else that an action or a middleware throws, an `Error` or any other value, gets a 500 that says nothing about
its cause, since its message and fields can hold what clients must not see:

```json
{ "type": "about:blank", "title": "Internal Server Error", "status": 500, "name": "InternalServerError" }
```

A client error keeps its own 4xx status: an error with a `status` or `statusCode` from 400 to 499 that either says its
message is for the client, with `expose: true` as Koa's `context.throw()` and the http-errors package set it, or was
raised while the request was checked, before the action ran. That is the case of the errors of a middleware before the
action, global or of the action, thrown or passed to `next`, of the `authorizationChecker`, of the `currentUserChecker`
and of a parameter decorator, such as the 401 of express-jwt or passport. The body has the name of the error, and its
message as the `detail` only when it is exposed, since such a message may quote the request:

```json
{ "type": "about:blank", "title": "Unauthorized", "status": 401, "name": "UnauthorizedError" }
```

Any other error of the action keeps the generic 500, whatever status it carries: the error of a request that the action
sent to another server, such as the one of axios, has the status of that server's answer. Throw an `HttpError` to choose
the status.

The errors of a [JSON action](parameters.md#request-bodies) are problem details whatever its successful response is,
such as a file with `@ContentType('text/csv')`. The other actions, those of a `@Controller()` without a JSON
`@ContentType()`, answer errors as text: the message of an `HttpError`, else its name; the message of a client error
when it is exposed, else the reason phrase of its status, else its name; or `Internal Server Error`. Every error
response is sent with `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`, and without the headers that the
action sets for its successes.

The headers of an error go out with it: those of the `headers` option of an `HttpError`, and the `Allow`, `Retry-After`
and `WWW-Authenticate` of a client error whose message is exposed, such as the one of
`context.throw(405, { headers: { Allow: 'GET' } })` on Koa, but none of its other headers. A 401 without a
`WWW-Authenticate` gets the challenge of the `authorizationChallenge` option, such as `'Bearer realm="api"'`, as RFC
9110 asks of every 401: those of `@Authorized()`, of the `currentUserChecker` and of an `UnauthorizedError` alike.

Messages never quote the request: no URL, query string or value. For example `Query parameter "page" is required.`,
`Given parameter page is invalid: its value cannot be parsed into number.`, `Authorization is required.` and
`Access is denied.`.

## Errors that no action answers

Some errors come before any action, or without one: those of the global middlewares that run before the routes, the 400
of a route parameter that is not valid percent-encoding, and the requests that no route answers. On a server whose
actions are all JSON, as `@JsonController()` declares them, they are problem details too, and on a server whose actions
are all text, text. On a server with both, they follow the `Accept` header of the request, with `Vary: Accept`: text
when it prefers `text/plain`, and problem details otherwise, as RFC 9457 allows.

`createKoaServer` answers the requests that Koa would answer with a 404 in text: a path that no route matches gets a
404, a method that the route of the path does not take a 405, with the methods it takes in `Allow`, and a method that
the router does not know, such as `PROPFIND`, a 501. An action that answers a 404 itself, as `@OnUndefined(404)` does,
keeps its answer. `useKoaServer` leaves these requests to the application, which may answer them itself; to have them
answered there too, create the driver, which takes the `cors`, `multer` and `bodyParser` options itself
([Koa](server.md#koa)):

```typescript
import Koa from 'koa';
import { createExecutor } from '@kken94/routing-controllers';
import { KoaDriver } from '@kken94/routing-controllers/koa';

const app = new Koa();
const driver = new KoaDriver(app);
// Before the controllers, so that it sees the response that every other middleware leaves.
driver.answerUnmatchedRequests();
createExecutor(driver, { controllers: [UserController] });
app.listen(3000);
```

On Express, a catch-all 404 inside `createExpressServer` would hide the routes and middlewares that the application
registers after it. `notFoundHandler()`, from `@kken94/routing-controllers/express`, answers with the problem details of
a 404 where the application registers it, last. It knows nothing of the actions of the server, so it always answers
problem details, whatever the actions and the `Accept` header of the request:

```typescript
import { createExpressServer, notFoundHandler } from '@kken94/routing-controllers/express';

const app = createExpressServer({ controllers: [UserController] });
// The routes and middlewares of the application.
app.use(notFoundHandler());
app.listen(3000);
```

It takes an `errorFormatter`, as the servers do, and leaves a response already under way to the step that started it.

## Development mode

With `development: true`, JSON error responses also carry the `stack`, text ones are the stack, and errors that are not
an `HttpError` show their name and message, as `name` and `detail`, never their other fields; an `HttpError` with a code
that is not the status of an error shows them with its 500. It is off unless set: NODE_ENV does not change it. Never
turn it on for a server that clients outside development reach.

## Shaping error responses

`errorFormatter` receives the error, the action and the default response, `{ status, body, headers }`, and returns the
response to send. It is the place to log errors and to change the bodies:

```typescript
import { randomUUID } from 'node:crypto';
import { createExpressServer } from '@kken94/routing-controllers/express';

const app = createExpressServer({
  controllers: [UserController],
  errorFormatter: (error, action, response) => {
    const instance = `urn:uuid:${randomUUID()}`;
    if (response.status >= 500 && error instanceof Error) logger.error(instance, error.name, error.message);
    // The problem details of a JSON action, with an instance that the logs can find.
    if (typeof response.body !== 'object' || response.body === null) return response;
    return { ...response, body: { ...response.body, instance } };
  },
});
```

Log the status, the name and the message of an error, and the method and the path of its request, rather than the whole
error or the URL: the fields of an error can hold what the request sent, such as the request itself with its
`Authorization` header, the errors of class-validator hold the values they refused, and a query string can carry a
token.

It must return, synchronously, an object with a status from 400 to 599, and with its headers, if any, in an object. When
it throws, or returns anything else, the default response is sent. A promise, from an `async` formatter that a cast let
through, also gets the default response, and its rejection is caught. To log to an asynchronous service, start the call
in the formatter without awaiting it, and catch its errors. It runs with the default error handler only.

Problem details repeat the status in the body: a formatter that changes the status changes `body.status` too, as in
`{ ...response, status: 503, body: { ...body, status: 503, title: 'Service Unavailable' } }`.

The headers of its response are sent, except those that frame the message, such as `Content-Length`. Their
`Content-Type` gives the media type of the body, which is sent as written when it is a string, and as JSON otherwise; a
`Content-Type` that is not a media type is ignored. The default response has `Content-Type: application/problem+json`
for problem details: keep its headers, as above, to send problem details, or leave them out. Without a `Content-Type`,
JSON actions answer the body as `application/json`, and the others send a string body as text and anything else as
`application/json`.

The successes have no formatter of their own: a global [interceptor](middlewares-and-interceptors.md#interceptors) with
the lowest priority receives each result last, with its action, and shapes it:

```typescript
import type { Request } from 'express';
import { type Action, Interceptor, type InterceptorInterface } from '@kken94/routing-controllers';

@Interceptor({ priority: -100 })
export class EnvelopeInterceptor implements InterceptorInterface {
  intercept(action: Action, data: unknown) {
    return { data, requestId: (action.request as Request).get('x-request-id') };
  }
}
```

An envelope hides a stream or an async iterable from the driver, which would send it as JSON, and the values that a
redirect or a template reads. When a server has such actions, attach the envelope to the other controllers and actions
with `@UseInterceptor(EnvelopeInterceptor)`, which keeps its priority, rather than list it in the `interceptors` option.

`defaultErrorHandler: false` turns the default responses off. On Express the errors then go to the next error middleware
of your application. On Koa they are rethrown, to a middleware of yours that catches them: Koa's own handler reads the
`status` of an error, not the `httpCode` of an `HttpError`, and would answer each of them with a 500.

## Errors after the response started

An error can come once the status and the headers of the response went out: on Express, the failure of a stream after
its first byte or of an async iterable after its first value, or of an `@UseAfter()` middleware after the action
answered; on Koa, the failure of a step after an action that answered itself, with `context.respond = false`. The
response cannot change anymore: the error is not answered, and Express closes a response cut short, so that the client
sees a failure rather than a short body. The `onLateError` option receives these errors, with the action of the request,
so that you can log them; the `errorFormatter` never sees them:

```typescript
import type { Request } from 'express';
import { createExpressServer } from '@kken94/routing-controllers/express';

const app = createExpressServer({
  controllers: [UserController],
  onLateError: (error, action) => {
    const { method, path } = action.request as Request;
    logger.error('The response was already under way', method, path, error instanceof Error ? error.name : error);
  },
});
```

A handler that throws or rejects is ignored. On Koa, the failure of a stream, or of an async iterable after its first
value, is Koa's: it closes the connection and emits `error` on the application, which `app.on('error', ...)` receives.
With `defaultErrorHandler: false`, the failure of a stream on Express goes to the error middlewares of the application,
after its first byte too: check `response.headersSent` there.

What an async iterable throws once its client left is dropped, since it is almost always the abort of what it waited
for. A failure of its clean-up, in the `finally` of a generator or in the `return()` of an iterator, goes to
`onLateError`, on both drivers and without the default error handler too.

## Error middlewares

On Express, a global middleware with an `error()` method receives the errors of the actions, before the default error
handler. It can answer, or pass the error on:

```typescript
import type { NextFunction, Request, Response } from 'express';
import { Middleware } from '@kken94/routing-controllers';
import type { ExpressErrorMiddlewareInterface } from '@kken94/routing-controllers/express';

@Middleware({ type: 'after' })
export class ErrorReporter implements ExpressErrorMiddlewareInterface {
  error(error: unknown, request: Request, response: Response, next: NextFunction): void {
    const reason = error instanceof Error ? `${error.name}: ${error.message}` : typeof error;
    console.error(request.method, request.path, reason);
    next(error);
  }
}
```

The default error handler is registered last, answers in the format of the action, and keeps the connection open.

Errors of requests that routing-controllers did not start, such as those of your own routes, pass it untouched.

Express raises some errors before an action starts, such as the 400 of its router for a malformed percent-encoding in a
path. In an application or router that `createExpressServer` or `createExpressRouter` creates, the default error handler
answers them, as [errors that no action answers](#errors-that-no-action-answers), without quoting the request. With
`useExpressServer` they go on to your application: Express's finalhandler answers them with an HTML page that quotes the
path, and a stack trace unless NODE_ENV is `production`. Run with `NODE_ENV=production`, or add an error middleware of
your own after `useExpressServer`.

## Startup errors

A server whose configuration cannot work stops when it starts. The error names what is wrong and the fix, and comes
before any route is registered, but for the syntax of a route, which the router reads as it registers it:

- a `ParamConfigurationError` lists every parameter that cannot be handled: an unknown type, a class-typed `@Param()`, a
  validated class without rules or with a `@ValidateNested()` property without a class, a class that class-transformer
  refuses for every value ([What validation never skips](validation.md#what-validation-never-skips)), a validated class
  with `classTransformer: false`, a `@HeaderParams()`, `@CookieParams()` or validated `@Session()` class with
  `whitelist` and `forbidNonWhitelisted`, a `@RawBody()` that is no `Buffer` or `Uint8Array`, or on an action with
  uploads, `@CurrentUser()` without `currentUserChecker`, uploads without `multer`, `@State()` on Express, and a
  `schema` option that is no Standard Schema validator or comes with `type`, `isArray`, `transform` or `validate`;
- an `AuthorizationCheckerNotDefinedError` when an action has `@Authorized()` and there is no `authorizationChecker`;
- a `TypeError` for a list that holds anything but classes with the decorator of that list
  ([Options](server.md#options)), a `routePrefix` with route syntax, the route of an action without its leading slash,
  such as `@Get('list')`, a string or regular expression route that does not start with `/` once the base route of its
  controller is in front of it, or a regular expression route behind a base route with route syntax
  ([Base routes and slashes](controllers.md#base-routes-and-slashes)), a middleware class without a `use()` or `error()`
  method, or without `use()` on Koa, an interceptor class without `intercept()`, a `cors` or `multer` option that is not
  a function, a `bodyParser` option that does not hold the options of the parsers of the driver, any of the three that
  `createExecutor` gets and the driver does not, a router with a prefix of its own in [`KoaDriver`](server.md#koa), an
  `errorFormatter` or `onLateError` that is not a function, an `authorizationChallenge` that is not the value of a
  header, a `responseValidation` with `whitelist` and without `forbidNonWhitelisted`, and the options of
  routing-controllers 0.11, `classToPlainTransformOptions`, `plainToClassTransformOptions` and `errorOverridingMap`;
- a `TypeError` for a route that is not in [the syntax of the routers](controllers.md#routes), such as `/:id?`, whose
  `cause` is the error of the router;
- a `TypeError` that lists the actions whose responses `responseValidation` would all refuse, or not check: a class of
  their `@ResponseSchema()` without validation rules, while `forbidUnknownValues` is on, its default, with a
  `@ValidateNested()` property without a class, or that class-transformer refuses for every value. Without the option,
  the classes of the responses are not checked, and an instance that class-transformer cannot write is a 500.

The decorators check their own arguments when they are applied: a status code out of range, or a decorator in the wrong
place, throws a `TypeError` while the class is defined.
