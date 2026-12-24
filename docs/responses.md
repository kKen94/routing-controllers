# Responses

What an action can return and how it goes out: statuses, headers, redirects, templates, files, streams, server-sent
events, and the check of the results against their classes. For the answers to errors, see [Errors](errors.md).

What an action returns becomes the body of the response: objects as JSON, class instances first turned into plain
objects with [class-transformer](validation.md#transforming-parameters-and-results). A `@JsonController()` sends a
string as a JSON string; a `@Controller()` sends it as text. A `bigint` goes out as the text of its decimal digits,
wherever it is in the result, and one that an action returns is sent as that string.

## Status codes

A result gets a 200, `null` a 204, and `undefined` a 404 (`NotFoundError`). Decorators change them:

<!-- not compiled: actions, shown without their controller class -->

```typescript
@Post('/')
@HttpCode(201)
create(@Body() post: NewPost) {
  return posts.create(post);
}

@Get('/:id')
@OnUndefined(PostNotFoundError)
getOne(@Param('id') id: number) {
  return posts.find(id);
}

@Delete('/:id')
@OnUndefined(204)
async remove(@Param('id') id: number): Promise<void> {
  await posts.remove(id);
}
```

`@OnNull` and `@OnUndefined` take a status code, or an error class to throw.
`defaults: { nullResultCode, undefinedResultCode }` sets them for every action. Status codes outside the integers 100 to
999 throw a `TypeError` when the decorator is applied.

`@HttpCode()` gives the status of a result that is neither `null` nor `undefined`: `null` keeps its 204, or the status
of `@OnNull()` or of the default, whatever `@HttpCode()` says. An action that answers JSON sends `null` as the JSON
`null` when its status has a body, such as the 404 of `@OnNull(404)`; `undefined`, and `null` from another action, are
sent with an empty body.

A redirect gets the 3xx status of its `@HttpCode()`, else a 302, and a page of `@Render()` the status of its
`@HttpCode()`, else a 200: the statuses of `@OnNull()`, `@OnUndefined()` and their defaults are for the other actions,
so that a redirect or a page whose action returns nothing is still sent. Their error classes are thrown for every
action: `@OnUndefined(NotFoundError)` answers a redirect whose action found nothing with a 404. Both drivers follow
these rules.

## Headers, redirects and templates

<!-- not compiled: actions, shown without their controller class -->

```typescript
@Get('/export')
@ContentType('text/csv')
@Header('Cache-Control', 'no-cache')
export() {
  return posts.toCsv();
}

@Post('/')
@HttpCode(201)
@Location('/posts/latest')
create(@Body() post: NewPost) {
  return posts.create(post);
}

@Get('/:id/source')
@Redirect('https://git.example.com/posts/:repository/:id')
source(@Param('id') id: number) {
  return { repository: 'blog', id };
}
```

The headers that these decorators set go out with the successful responses only, never with an error. A cookie is set on
the `@Res()`: [How do I set a cookie on a response?](recipes.md#how-do-i-set-a-cookie-on-a-response) shows how.
`@ContentType()`, or `@Header('Content-Type', ...)`, which means the same, also decides how the result goes out: as JSON
when it is a JSON type, such as `application/vnd.api+json`, and as it is otherwise, so that a string of CSV has no
quotes.

A redirect has the status 302, or the 3xx status of `@HttpCode()`: `@HttpCode(301)` for a permanent one, or
`@HttpCode(307)` and `@HttpCode(308)` to have the client send the same method and body again.

`@Redirect()` fills each `:name` of its URL with the value of the same name in the result, URL-encoded, so a value stays
inside its segment: `../admin` becomes `..%2Fadmin`. An action that returns a string redirects there instead, and one
that returns nothing to the URL as written. A name without a value is a 500. The result is read after the interceptors,
so an interceptor that wraps the results, such as `{ payload: result }`, hides the values that the template needs: apply
such an interceptor to the controllers without redirects.

A string that the action returns is used as written, as the `Location` of the response. Never return one that the
request gave, such as a `?next=` parameter, without checking it: a link to your server would send its users to any site.
Compare its origin, `new URL(target, base).origin` with your own URL as `base`, with a list of the origins you allow; a
check that the target starts with `/` lets `//evil.example` and `/\evil.example` through, which browsers take for other
hosts. Prefer a template, whose values are URL-encoded inside their segments; a template whose host is a `:name`, such
as `https://:host/`, still takes the host from the result.

`@Render('template')` renders a template with the result as its locals: on Express through the view engine of the
application, on Koa through a renderer that gives the context a `render` method, such as @koa/ejs. A template that
renders nothing is sent as an empty page.

## Streams, async iterables and binary data

A Node.js stream, a web `ReadableStream`, or a readable stream of another library with the methods and fields of a
Node.js `Readable`, such as those of readable-stream, is piped to the response, and a `Buffer` or another typed array is
sent as bytes, without class-transformer. Another object with a `pipe()` method, such as an RxJS Observable, is no
stream: it goes out as JSON, and [Server-sent events](#server-sent-events) shows how to send its values. Set their type
with `@ContentType()`: without it, both drivers send them as `application/octet-stream`, so that a browser never takes
the bytes, such as those of a file a user uploaded, for a page of your site. On Express, a stream that fails, or closes
before its end, is answered as an error of the action before its first byte; after it, the response is cut, and the
error goes to [`onLateError`](errors.md#errors-after-the-response-started). The stream is destroyed when the client
leaves. On Koa, Koa pipes the stream itself, closes the connection when the stream fails, and emits `error` on the
application.

An action can also return an async iterable, such as an `async *` method or the cursor of a database: its values go out
one at a time, as the client reads them, so that a long list is never whole in memory.

<!-- not compiled: actions, shown without their controller class -->

```typescript
// [{"id":1,"title":"..."},{"id":2,"title":"..."}], sent while the cursor is read.
@Get('/export')
async *export() {
  for await (const post of posts.cursor()) yield post;
}

// The same values, each on a line of its own.
@Get('/export.ndjson')
@ContentType('application/x-ndjson')
exportLines() {
  return posts.cursor();
}
```

The media type of the response gives the format of the values. It is the one of `@ContentType()`, or the one that a
middleware set, or else JSON for a [JSON action](parameters.md#request-bodies) and bytes for another:

| Media type                                                          | What goes out                                                                             |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `application/json`, or a type with the `+json` suffix               | A JSON array of the values, with `null` for one that JSON leaves out, such as `undefined` |
| `application/x-ndjson`, `application/ndjson` or `application/jsonl` | The JSON of each value, on a line of its own                                              |
| `text/event-stream`                                                 | [Server-sent events](#server-sent-events)                                                 |
| any other                                                           | Strings, in UTF-8, and bytes, as they are; another value is an error                      |

A stream that holds objects, a Node.js one in object mode or a web one, goes out in the same way. When its first value
is a string or bytes, the stream is already written, as the body of a `fetch` or a stream of CSV lines, and goes out as
it is. One that ends without a value is an empty list for a JSON action: give an action that sends bytes its
`@ContentType()`.

A result that is no iterable goes out as any other: a string under `application/x-ndjson` is a text of lines that is
already written, and an object is its JSON.

Only the result itself is read this way. An async iterable inside an object is `{}` in its JSON, and so is the result of
a `*` method without `async`, a sync generator: return its list, `[...values]`. An object that has data of its own and
is an async iterable too, such as a page of an API client, is iterated, and its iterator may fetch every page: return
`page.data` or `{ ...page }` to send that page.

The response starts with the first value. An error before it, such as that of the query, is answered as any error of the
action, on both drivers, and an iterable that never gives a value leaves the request open. After it, an error cuts the
response, which a client never takes for a whole one: Express gives the error to
[`onLateError`](errors.md#errors-after-the-response-started), and Koa emits `error` on the application.

Each value is read once the response takes it, so a slow client holds the others back. When the client leaves, the
iterable is closed: a generator runs its `finally`, to release a cursor for example, once what it waits for settles, and
a stream is destroyed. The same happens when an interceptor fails after the action returned them. A `HEAD` request, and
an action whose status has no body, such as a 204, read the first value, then close the iterable.

## Server-sent events

With `@ContentType('text/event-stream')`, each value of an async iterable goes out as an event, which the `EventSource`
of a browser receives
([typestack/routing-controllers#848](https://github.com/typestack/routing-controllers/issues/848)):

```typescript
import { on } from 'node:events';
import type { Response } from 'express';
import { ContentType, createParamDecorator, Get, JsonController } from '@kken94/routing-controllers';
import type { ServerSentEvent } from '@kken94/routing-controllers';

// A signal that aborts when the client leaves. On Koa, the response of Node.js is `action.context.res`.
const ClientSignal = createParamDecorator({
  value: action => {
    const left = new AbortController();
    (action.response as Response).once('close', () => left.abort());
    return left.signal;
  },
});

@JsonController('/prices')
export class PriceController {
  @Get('/events')
  @ContentType('text/event-stream')
  async *events(@ClientSignal signal: AbortSignal): AsyncGenerator<ServerSentEvent> {
    // Opens the response before the first price: the headers go out with the first value.
    yield { comment: 'open' };
    for await (const [price] of on(prices, 'change', { signal })) {
      yield { event: 'price', id: price.id, data: price };
    }
  }
}
```

A string is the data of an event. An object has the fields of a `ServerSentEvent`, `data`, `event`, `id`, `retry` and
`comment`, and a value in at least one of them. The `data` is sent as it is when it is a string, and as JSON otherwise,
through [class-transformer](validation.md#transforming-parameters-and-results) as any result. Any other value is an
error, such as `{ temperature: 5 }`, which the client would drop in silence: put it in `data`.

A result that is no async iterable holds no events: a list, a sync generator, a single event or an RxJS Observable is an
error, which says what the action returned. Only a string, bytes and a stream of them go out, as events that you wrote
yourself. A web `ReadableStream` sends the values of an Observable, and ends its subscription when the client leaves:

<!-- not compiled: rxjs is not a dependency of this package -->

```typescript
import type { Observable, Subscription } from 'rxjs';

export function valuesOf<T>(observable: Observable<T>): ReadableStream<T> {
  let subscription: Subscription | undefined;
  return new ReadableStream<T>({
    start(controller) {
      subscription = observable.subscribe({
        next: value => controller.enqueue(value),
        error: error => controller.error(error),
        complete: () => controller.close(),
      });
    },
    cancel: () => subscription?.unsubscribe(),
  });
}
```

`data` and `comment` can have several lines. `event` and `id` take one, `id` without NUL characters, and `retry` a whole
number of milliseconds: anything else is an error, so that text which comes from a client never writes an event of its
own.

The response has the headers `Cache-Control: no-store, no-transform` and `X-Accel-Buffering: no`, unless the action or a
middleware sets them, so that the proxies and the compression on the way neither store the events nor hold them back. A
proxy may close a connection that stays silent: send a comment from time to time, such as `{ comment: 'still here' }`.

When the client leaves, a generator ends only once what it waits for settles, which on a silent source may be never:
give that source a signal, as above. An iterable that is itself the result, with no generator around it, is closed at
once.

A client that lost its connection opens another one, and sends the `id` of the last event that it received in the
`Last-Event-ID` header: read it with `@HeaderParam('last-event-id')`, and start with the events after it.

On Koa, each client that leaves makes the application emit an `error` whose `code` is `ERR_STREAM_PREMATURE_CLOSE`:
leave it out of the logs. A server with open events does not stop with `server.close()`, which waits for every response:
call `server.closeAllConnections()` too.

## Validating responses

With the `responseValidation` option, each result that goes out as JSON is validated against the classes of its
`@ResponseSchema()`, those that the OpenAPI document gives it
([typestack/routing-controllers#745](https://github.com/typestack/routing-controllers/issues/745)):

```typescript
import { IsEmail, IsInt } from '@kken94/class-validator';
import { Get, JsonController, Param, ResponseValidationError } from '@kken94/routing-controllers';
import { createExpressServer } from '@kken94/routing-controllers/express';
import { ResponseSchema } from '@kken94/routing-controllers/openapi';

class UserResponse {
  @IsInt()
  id!: number;

  @IsEmail()
  email!: string;
}

@JsonController('/users')
export class UserController {
  @Get('/:id')
  @ResponseSchema(UserResponse)
  get(@Param('id') id: number) {
    return users.find(id);
  }
}

const app = createExpressServer({
  controllers: [UserController],
  // Also refuses the properties that the classes exclude or do not declare, such as the password of an entity.
  responseValidation: { whitelist: true, forbidNonWhitelisted: true },
  errorFormatter: (error, action, response) => {
    // The message names the properties and their rules, never their values: the errors would log the password.
    if (error instanceof ResponseValidationError) logger.error(error.message);
    return response;
  },
});
```

The value checked is the one that goes out: the plain object or array that `instanceToPlain` makes of the result, built
into an instance of each class with the names of the responses. The classes are those of the controller and of the
action for the status of the success, from `@HttpCode()` or 200: the schemas of that code, or else of its range such as
`2XX`, or else of `default`, with `isArray` for an array and a JSON media type. A result that matches one of them goes
out. One that matches none is a fault of the server: the client gets the generic 500, and the `errorFormatter` receives
a `ResponseValidationError`, with the `errors` of class-validator, whose values are those of the result: log its
message, or set `validationError: { value: false }` in the option. Schemas named by a string, types such as `String`,
`null` and `undefined`, errors, binary data, streams of bytes, redirects and templates are not validated.

A property that did not go out is not validated: one that `@Exclude()` or a group keeps out of the responses, one that a
condition of `@Exclude()` left out of this one, and, with `exposeNullFields: false`, one that `@IsNullable()` lets be
null. Any other property that is missing is `undefined` for the rules, as the OpenAPI document describes it: an error
unless it is optional, one that only the server can set included. The defaults of the classes never take its place, and
neither does what a `@Transform()` or a getter makes of it. The errors have the names that go out, such as `product_id`.
A result that class-transformer leaves as it is, with `transformResponse: false` or `classTransformer: false`, is read
by the names of its class.

Each value of an [async iterable](#streams-async-iterables-and-binary-data) that goes out as a JSON array is validated
before it goes out, as an item of a list, which a class describes with `isArray`. When the first one does not match, the
client gets the 500; a later one cuts the response. The error names its position, as in `[3].id (isInt)`. The lines of
NDJSON and the server-sent events are not validated.

The results are validated, never changed. `whitelist` alone would strip nothing from what goes out, while it seems to,
so it is a startup error: add `forbidNonWhitelisted: true`, as above, to refuse a result with properties that the
classes exclude or do not declare. So is a class that would refuse every result, or not check a property of it: one
without validation rules, while `forbidUnknownValues`, the default, rejects such values, or one with a
`@ValidateNested()` property whose class class-transformer cannot know. The error lists the actions, as for
[parameters](validation.md#what-validation-never-skips). To send only what a class declares, use `@Exclude()` and
`@Expose()` of [class-transformer](validation.md#transforming-parameters-and-results).

The option is off by default, since each result is then converted and validated once more: turn it on where the cost is
acceptable, such as in development and in the tests.
