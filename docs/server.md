# Servers

How to create a server, or to add your controllers to an application that you have, with every option. The last part
lists where Express and Koa differ. The examples use `UserController` and the like for controllers of yours, as those of
the [controllers guide](controllers.md).

## Express

`createExpressServer` creates an Express application with your controllers:

```typescript
import 'reflect-metadata';
import { createExpressServer } from '@kken94/routing-controllers/express';

const app = createExpressServer({
  routePrefix: '/api',
  controllers: [UserController],
});
app.listen(3000);
```

`useExpressServer` adds them to an application you created, after the middlewares and settings you registered on it:

```typescript
import 'reflect-metadata';
import express from 'express';
import { useExpressServer } from '@kken94/routing-controllers/express';

const app = express();
app.set('trust proxy', 1);
useExpressServer(app, { controllers: [UserController] });
app.listen(3000);
```

Both return the Express application, typed as such. The application that `createExpressServer` creates does not send the
`X-Powered-By: Express` header, which only tells every client what the server runs; `app.enable('x-powered-by')` turns
it back on. `useExpressServer` leaves the settings of your application as they are: call `app.disable('x-powered-by')`
on it yourself.

`createExpressRouter` creates an Express router, for an application to mount among its own routes and middlewares
([typestack/routing-controllers#1352](https://github.com/typestack/routing-controllers/issues/1352)):

```typescript
import 'reflect-metadata';
import express from 'express';
import { createExpressRouter, notFoundHandler } from '@kken94/routing-controllers/express';

const app = express();
app.use('/api', createExpressRouter({ controllers: [UserController] }));
// The actions read :tenantId with @Param('tenantId'): the router merges the parameters of its mount path.
app.use('/tenants/:tenantId', createExpressRouter({ controllers: [MemberController] }));
// The problem details of a 404 for the requests that nothing answered: see Errors that no action answers.
app.use(notFoundHandler());
app.listen(3000);
```

A request that an action answers ends in the router, after the global `after` middlewares: the routes and middlewares
the application registers after it, such as the 404 handler above, see only the other requests. The router answers the
errors of its own steps, while those of the application's middlewares before it never reach it. `useExpressServer` also
takes a router of your own, such as one made with `express.Router({ caseSensitive: true })`.

## Koa

`createKoaServer` and `useKoaServer` do the same for Koa:

```typescript
import 'reflect-metadata';
import Koa from 'koa';
import { useKoaServer } from '@kken94/routing-controllers/koa';

const app = new Koa();
useKoaServer(app, { routePrefix: '/api', controllers: [UserController] });
app.listen(3000);
```

The `routePrefix` mounts them under a path of the application. As on Express, a request that an action answers ends
after the global `after` middlewares, and the other requests go on to the middlewares the application registers after
`useKoaServer`.

`KoaDriver` takes a router of your own, such as one made with `new Router({ sensitive: true })` of @koa/router, and
`createExecutor` registers the routes in it. Give the prefix in `routePrefix`: a router with a prefix of its own stops
the server at startup. The `cors`, `multer` and `bodyParser` options go to the driver, and `createExecutor` throws for
one that the driver did not get:

```typescript
import Router from '@koa/router';
import Koa from 'koa';
import { createExecutor } from '@kken94/routing-controllers';
import { KoaDriver } from '@kken94/routing-controllers/koa';

const app = new Koa();
const router = new Router({ sensitive: true });
const driver = new KoaDriver(app, router, { bodyParser: { jsonLimit: '2mb' } });
createExecutor(driver, { routePrefix: '/api', controllers: [UserController] });
app.listen(3000);
```

## Options

Their type is `ExpressServerOptions`, from `@kken94/routing-controllers/express`, or `KoaServerOptions`, from
`@kken94/routing-controllers/koa`. `RoutingControllersOptions`, from `@kken94/routing-controllers`, is the part that
both frameworks share: all but `cors`, `multer` and `bodyParser`.

| Option                   | Default | Description                                                                                                                                     |
| ------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `controllers`            | none    | The controller classes, decorated with `@Controller()` or `@JsonController()`, in the order their routes are registered.                        |
| `middlewares`            | none    | The global middleware classes, decorated with `@Middleware()`.                                                                                  |
| `interceptors`           | none    | The global interceptor classes, decorated with `@Interceptor()`.                                                                                |
| `routePrefix`            | none    | A path in front of every route and global middleware, such as `/api`.                                                                           |
| `validation`             | `true`  | Validates the class parameters; an object gives the options of `@kken94/class-validator`.                                                       |
| `responseValidation`     | `false` | Validates the JSON results against their `@ResponseSchema()`: see [Validating responses](responses.md#validating-responses).                    |
| `classTransformer`       | `true`  | Builds class instances from requests and turns results into plain objects with `@kken94/class-transformer`.                                     |
| `plainToInstanceOptions` | none    | The options of `plainToInstance`, for parameters, such as a [naming policy](validation.md#names-in-requests-and-responses).                     |
| `instanceToPlainOptions` | none    | The options of `instanceToPlain`, for results, such as the same policy.                                                                         |
| `authorizationChecker`   | none    | Decides whether a request may run an action with `@Authorized()`.                                                                               |
| `currentUserChecker`     | none    | Gives the user of a request, for `@CurrentUser()`.                                                                                              |
| `defaultErrorHandler`    | `true`  | Turns the default error responses on or off.                                                                                                    |
| `errorFormatter`         | none    | Shapes the error responses: see [Shaping error responses](errors.md#shaping-error-responses).                                                   |
| `authorizationChallenge` | none    | The `WWW-Authenticate` of the 401 responses without one, such as `Bearer realm="api"`.                                                          |
| `onLateError`            | none    | Receives the errors that come after the response started: see [Errors after the response started](errors.md#errors-after-the-response-started). |
| `development`            | `false` | Adds the stack, and the name and message of other errors, to error responses. NODE_ENV does not change it.                                      |
| `defaults`               | none    | `nullResultCode`, `undefinedResultCode`, and `paramOptions.required`, the default of every parameter.                                           |
| `cors`                   | none    | A CORS middleware: see [CORS](#cors).                                                                                                           |
| `multer`                 | none    | multer on Express, @koa/multer on Koa: see [Uploads](parameters.md#uploads).                                                                    |
| `bodyParser`             | none    | The options of the body parsers, such as their limits: see [Request bodies](parameters.md#request-bodies).                                      |

Only the classes you list are registered: an omitted or empty list registers none, and decorating a class does not
register it. Each class of a list needs the decorator of that list. One without it, such as a service or the base class
of some controllers, stops the server at startup, with a `TypeError` that names every such class of the list: its routes
would otherwise be missing without a sign. So does a string, such as the glob patterns of routing-controllers 0.11: list
the classes themselves, imported from their modules.

## CORS

Pass a CORS middleware, which runs before every route and middleware:

```typescript
import cors from 'cors';
import { createExpressServer } from '@kken94/routing-controllers/express';

const app = createExpressServer({
  cors: cors({ origin: 'https://example.com' }),
  controllers: [UserController],
});
```

```typescript
import koaCors from '@koa/cors';
import { createKoaServer } from '@kken94/routing-controllers/koa';

const app = createKoaServer({
  cors: koaCors({ origin: 'https://example.com' }),
  controllers: [UserController],
});
```

`cors: true` and an object of options, which routing-controllers 0.11 took, stop the server at startup with this fix.

## In production

- Keep `development` off, its default: it adds the stacks, and the messages of the errors that are not HTTP errors, to
  the error responses.
- With `useExpressServer`, run with `NODE_ENV=production`, or add an error middleware of your own after it: the errors
  that Express raises before an action starts reach the handler of Express, which otherwise answers with a stack trace
  ([Error middlewares](errors.md#error-middlewares)).
- Turn off `X-Powered-By` on an application that you give to `useExpressServer`, as `createExpressServer` does.
- Log the name, the message and the status of errors, and the method and the path of requests: whole errors, URLs and
  headers can carry credentials ([Shaping error responses](errors.md#shaping-error-responses)).
- Return redirect targets that you checked
  ([Headers, redirects and templates](responses.md#headers-redirects-and-templates)).

## Differences between the drivers

Both drivers follow the same rules, with these differences:

- `@State()` and `@Ctx()` are for Koa, and error middlewares (`error()`) for Express.
- Both parse only JSON bodies for JSON actions. For the others, Express parses text bodies, and Koa JSON and form bodies
  with @koa/bodyparser. A JSON action opts in to forms through the options of `@Body()` on Koa, and through a
  middleware, such as `express.urlencoded()`, on Express ([Request bodies](parameters.md#request-bodies)).
- The body parsers have their own limits: Express takes JSON and text bodies up to 100kb, Koa JSON up to 1mb and forms
  up to 56kb, so that a body of 150kb gets a 413 on Express and reaches the action on Koa. Their options differ too:
  `limit` in `bodyParser: { json, text }` on Express, `jsonLimit`, `formLimit` and `textLimit` on Koa.
- `@RawBody()` next to a parsed body gives the exact bytes on Express, and on Koa those of the text that @koa/bodyparser
  decoded, in UTF-8. They are the same for JSON in UTF-8, but a byte order mark is left out, and bytes that are no UTF-8
  are replaced, so that the signature of such a body does not match. `@RawBody()` alone gives the exact bytes on both.
- A string that a `@Controller()` action returns is sent as `text/html` by Express, and as `text/plain` by Koa unless it
  starts with `<`.
- `@ContentType()` with a value that is not a media type is sent as `text/html` by Express, and as written by Koa.
- The parameter of a wildcard such as `*path` is the list of its segments on Express, and the matched path on Koa.
- A strict or case-sensitive router is a setting of the application given to `useExpressServer`, `strict routing` or
  `case sensitive routing`, or an option of the `express.Router()` given to it, `strict` or `caseSensitive`; on Koa, it
  is an option of the @koa/router given to [`KoaDriver`](#koa), `strict` or `sensitive`. It answers the same requests on
  both ([Strict routers](controllers.md#strict-routers)).
- A route parameter that is not valid percent-encoding gets a 400 on both drivers. In an application of your own, given
  to `useExpressServer`, Express's router raises it before any step of routing-controllers, so that it goes on to the
  error middlewares of the application; on Koa, and in what `createExpressServer` and `createExpressRouter` create,
  routing-controllers answers it.
- Koa normalizes an absolute redirect URL: `http://example.com` becomes `http://example.com/`.
- The `after` middlewares run once the response is out on Express, where `getResponseBody()` gives what was sent, and
  before its body goes out on Koa, where `context.body` holds it
  ([The order of a request](middlewares-and-interceptors.md#the-order-of-a-request)).
- An `@UseAfter()` middleware that fails after the action: Express has sent the answer, so it keeps it, and the error
  goes to [`onLateError`](errors.md#errors-after-the-response-started), not to the `errorFormatter`. Koa sends nothing
  before its middlewares end, so it answers the error instead, through the `errorFormatter`.
- A stream or an async iterable that fails after its first byte: Express closes the connection and gives the error to
  `onLateError`; Koa closes it and emits `error` on the application, as it does, with the code
  `ERR_STREAM_PREMATURE_CLOSE`, for each client that leaves before the end.
- The settings `json replacer` and `json escape` of an Express application hold for each value of an async iterable, as
  for every result that goes out as JSON; `json spaces` does not. Koa has no such settings.
- The requests that no route matches: `createKoaServer` answers them as the other errors of the server, with a 404, a
  405 or a 501; on Express, register [`notFoundHandler()`](errors.md#errors-that-no-action-answers) after your routes,
  which always answers problem details, even on a server whose actions are text.
- With `defaultErrorHandler: false`, errors go to the error middlewares of Express, and are rethrown on Koa.
