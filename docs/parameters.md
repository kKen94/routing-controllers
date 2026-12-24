# Parameters

How an action reads the route, the query, the headers, the body, files and the session, and how each value is converted.
[Validation and transformation](validation.md) says what happens to the classes, and
[Extending the library](extending.md#custom-parameter-decorators) how to write a decorator of your own.

| Decorator                  | Value                                                              |
| -------------------------- | ------------------------------------------------------------------ |
| `@Param('id')`             | A route parameter.                                                 |
| `@Params()`                | All route parameters, as an object or a class.                     |
| `@QueryParam('page')`      | A query string parameter.                                          |
| `@QueryParams()`           | The query string, as an object or a class.                         |
| `@HeaderParam('x-tenant')` | A request header, by name in any case.                             |
| `@HeaderParams()`          | The request headers, their names in lower case.                    |
| `@CookieParam('theme')`    | A cookie.                                                          |
| `@CookieParams()`          | The cookies.                                                       |
| `@Body()`                  | The request body.                                                  |
| `@BodyParam('name')`       | A property of the request body.                                    |
| `@RawBody()`               | The bytes of the request body, in a `Buffer`.                      |
| `@UploadedFile('avatar')`  | The file of a multipart field.                                     |
| `@UploadedFiles('photos')` | The files of a multipart field.                                    |
| `@Session()`               | The session, which a session middleware sets.                      |
| `@SessionParam('cart')`    | A property of the session.                                         |
| `@State()`                 | Koa's `ctx.state`, or one of its properties with `@State('user')`. |
| `@CurrentUser()`           | The user that the `currentUserChecker` option gives.               |
| `@Req()`, `@Res()`         | The request and the response of the framework.                     |
| `@Ctx()`                   | Koa's context.                                                     |

The decorators that read a value also take options: `required`, `type`, `isArray`, `parse` (JSON), `validate`,
`transform` (class-transformer options) and `schema` (a validator of [Standard Schema](validation.md#standard-schema)).
`@Body()` and `@BodyParam()` also take `options`, those of the body parser of the action
([Request bodies](#request-bodies)); `@RawBody()` takes only these and `required`. A named parameter, such as
`@BodyParam('name')` or `@QueryParam('page')`, reads an own property of its object: a name that the prototype of the
object answers, such as `constructor` or `toString`, has no value, so that a required one is missing rather than given a
function.

## Types and conversion

Values from the route, the query string, headers and cookies are strings. Each is converted to the declared type of its
parameter:

| Declared type                | Conversion of the string                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `string`                     | none                                                                                                             |
| `number`                     | a finite decimal number, such as `42`, `-1.5` or `2.5e3`                                                         |
| `bigint`                     | decimal digits with an optional sign, such as `9007199254740993123`                                              |
| `boolean`                    | `'true'` and `'1'` are true, `'false'` and `'0'` false; in the query string, `''` is true too, as in `?debug`    |
| `Date`                       | a date-time of RFC 3339 with an offset, such as `2026-12-16T10:00:00Z`                                           |
| an array, such as `string[]` | a single value becomes a list of one, repeated values a list of strings: see [the type option](#the-type-option) |
| a class                      | an instance built with class-transformer, then [validated](validation.md): see below                             |

Anything else gets a 400, such as `''`, `' 1'`, `0x10` or `Infinity` for a number, `1.0` or `1e3` for a `bigint`, and a
date alone for a `Date`.

A number and a date are read as class-transformer reads them, strictly: a value that `Number()` or `new Date()` would
read some other way, such as a blank string as 0, `0x10` as 16, or `Dec 25 2026` in the time zone of the server, is
refused rather than guessed. A date-time of RFC 3339 names one instant on every server, and its fields must be a real
date and time: `2026-02-30T10:00:00Z` gets a 400. A date alone, such as `2026-12-16`, names no instant: declare such a
parameter as a `string`.

A `string`, `number`, `bigint`, `boolean` or `Date` parameter takes one value. A list, such as a repeated query
parameter, or an object, such as `{ "$ne": null }` in a JSON body or `?role[$ne]=admin` under the extended query parser
of Express, gets a 400 `ParamNormalizationError`, so that `limit > 100` checks a number and a string parameter holds a
string. Declare the parameter as an array, or give it `isArray: true`, to take a list.

A JSON body gives its values with their JSON types. A `@Body()` or a `@BodyParam()` of one of these types takes a JSON
value of its declared type, or a string that converts to it as above; a `Date` also takes a number of milliseconds, and
a `bigint` an integer up to `Number.MAX_SAFE_INTEGER`, past which a number of JSON loses digits. Any other value gets
the same 400: `{ "name": 123 }` for a `string`, `1` for a `boolean`, or `true` for a `number`, so that a string
parameter never receives a number, which code such as `Buffer.from()` or a password hash would reject with a 500. The
items of a typed list, such as `@BodyParam('ids', { type: Number }) ids: number[]`, are checked the same way, `null`
included.

A `bigint`, such as the id of a `bigint` column of a database, travels as the text of its digits, since JSON has none.
In a class, `@Type(() => BigInt)` reads it from a body, and `@IsBigInt()` refuses what is none; a [result](responses.md)
that holds one sends its text:

```typescript
import { Type } from '@kken94/class-transformer';
import { IsBigInt } from '@kken94/class-validator';
import { Body, Get, JsonController, Param, Post } from '@kken94/routing-controllers';

export class Invoice {
  @Type(() => BigInt)
  @IsBigInt()
  customerId!: bigint;
}

@JsonController('/invoices')
export class InvoiceController {
  // GET /invoices/9007199254740993123 answers { "id": "9007199254740993123" }.
  @Get('/:id')
  getOne(@Param('id') id: bigint) {
    return { id };
  }

  // { "customerId": "9007199254740993123" } comes in and goes out as it is.
  @Post('/')
  create(@Body() invoice: Invoice) {
    return invoice;
  }
}
```

The items of an array from the route, the query string, a header or a cookie are strings: an object or a list among
them, such as `?ids[0][$ne]=x` under the extended query parser, gets the same 400. The items of an array from a JSON
body, such as `@BodyParam('ids') ids: string[]`, are not checked: they keep their JSON types, objects included. Give the
`type` option, such as `{ type: String }`, or a class, to have them checked.

A class-typed `@QueryParam`, `@HeaderParam` or `@CookieParam` is parsed as JSON first. For `@QueryParams()`,
`@HeaderParams()`, `@CookieParams()` and `@Params()` of a class, each string is converted to the declared type of the
property that it fills, in a copy: the request objects are never changed. The property has the name that the client
sends, so `?page_size=20` gives the number 20 to `@Expose({ name: 'page_size' }) pageSize: number`, and to `pageSize`
under a [naming policy](validation.md#names-in-requests-and-responses). A string that fills no property stays as it is.

```typescript
import { IsInt, IsOptional, IsString, Max, Min } from '@kken94/class-validator';
import { Get, JsonController, QueryParams } from '@kken94/routing-controllers';

class PostQuery {
  @IsOptional()
  @IsString()
  search?: string;

  @IsInt()
  @Min(1)
  @Max(100)
  limit!: number;
}

@JsonController('/posts')
export class PostSearchController {
  @Get('/search')
  search(@QueryParams() query: PostQuery) {
    return posts.search(query.search, query.limit);
  }
}
```

`GET /posts/search?limit=20` gives a `PostQuery` whose `limit` is the number 20.

Two kinds of properties take their string in another way:

- One that holds a list, by its declared type, an array or a `Set`, or by its rules, `@IsArray()` or one with
  `each: true`, takes a single value as a list of one: `?tags=a` gives `['a']` to `tags`. The items stay strings, unless
  `@Type(() => Number)` converts them.
- One that holds an object, such as a class or a `Map`, is parsed as JSON, and so is one that TypeScript records as
  `Object`, such as an interface, `any`, a union with `undefined` or `null` under `strict`, or a generic type such as
  `keyof T`: declare it with a concrete type, such as `string`, to receive the string. When a `@Transform()` makes the
  object, without a `@Type()`, its function receives the string as it came, such as that
  [of an `ObjectId`](validation.md#values-of-other-libraries). With an
  [`@AnyOf()`](https://github.com/kKen94/class-validator/blob/main/docs/nested-objects.md#one-of-several-rules), such as
  that of a `string | string[]`, a property recorded as `Object` receives the string as it came, or the list of a
  repeated key.

## The type option

TypeScript records the type of a parameter as written, which is not always the type you mean. The `type` option says
which:

<!-- not compiled: actions, shown without their controller class -->

```typescript
@Post('/batch')
createMany(@Body({ type: NewPost }) items: NewPost[]) {
  return items.map(item => posts.create(item));
}

@Get('/by-tags')
byTags(@QueryParam('tag', { type: String }) tags: string[]) {
  return posts.withTags(tags);
}
```

For a parameter declared as an array, `type` is the type of its items: those of a class are built and validated one by
one, and `?ids=1&ids=2` gives `[1, 2]` to `@QueryParam('ids', { type: Number }) ids: number[]`. A single value, such as
`?ids=1` or `{ "ids": 1 }` in a JSON body, becomes a list of one. `isArray: true` says that the parameter is a list
where TypeScript records no type that does.

The startup check tells you when a type is needed. TypeScript records `Object` for an interface, `any`, `unknown`, and a
union with `undefined` or `null` under `strict`: write `page?: number` rather than `page: number | undefined`. A class
imported with `import type` is recorded as `Function`: import it as a value.

## Required parameters

`required: true` answers a 400 when the value is missing:

<!-- not compiled: an action, shown without its controller class -->

```typescript
@Get('/')
list(@QueryParam('page', { required: true }) page: number) {
  return posts.list(page);
}
```

A value is missing when it is `undefined`, `null` or `''`. For `@QueryParams()`, `@HeaderParams()`, `@Params()` and
`@CookieParams()`, an empty object `{}` is missing too, since the frameworks give one when the request has none; for
`@UploadedFiles()`, an empty list. A body is missing when the request carries none, as its `Content-Length` and
`Transfer-Encoding` headers tell: `{}` and `[]` that the client sent are bodies, so that the validation says which
fields they lack. `@Param()`, `@Session()` and `@State()` are required unless their options say otherwise, and
`defaults: { paramOptions: { required: true } }` makes every other parameter required.

The check runs on the value as the request gives it, before conversion and validation, so a class with default values
does not hide a missing body. It applies to every kind of parameter, those of
[custom decorators](extending.md#custom-parameter-decorators) included. Without `required`, a missing body is an empty
one: `{}` for a class, whose validation runs on it, and for an object of no class, `[]` for a list, and `''` for a
`string`. A `number`, or any other type, receives `undefined`.

## Query strings

Both drivers parse query strings without nesting: `?filter[name]=Ada` gives the key `filter[name]`, not an object, and a
repeated key gives a list. On Express, the extended parser gives nested objects: set it on your application before
adding the controllers.

```typescript
import express from 'express';
import { useExpressServer } from '@kken94/routing-controllers/express';

const app = express();
app.set('query parser', 'extended');
useExpressServer(app, { controllers: [PostController] });
```

A class of `@QueryParams()` reads such a key with any parser, on both drivers: the path of an `@Expose()` names its
parts, and the string is converted as that of any other property.

```typescript
import { Expose } from '@kken94/class-transformer';
import { IsInt, IsOptional, Max, Min } from '@kken94/class-validator';

export class PageQuery {
  // ?page[size]=20
  @Expose({ path: ['page', 'size'] })
  @IsInt()
  @Max(100)
  size!: number;

  // ?page[size]=20&page[number]=3
  @Expose({ path: ['page', 'number'] })
  @IsOptional()
  @IsInt()
  @Min(1)
  number?: number;
}
```

A key that names no such property stays one key, and so does one whose place holds something else, as `page[size]` after
`page=2`. `@Expose({ name: 'page[size]' })` names that very key. The [OpenAPI document](openapi.md) has one parameter
for the parts of a key, here `page`, an object with the style `deepObject`.

## Request bodies

`@Body()` and `@BodyParam()` read the body that the driver parses for the actions that use them, whatever the method of
the request. A JSON action, one of a `@JsonController()` or one with a JSON `@ContentType()`, parses JSON bodies only,
on both drivers, whatever its response is, such as a file with `@ContentType('text/csv')`: those of `application/json`,
`application/json-patch+json`, `application/vnd.api+json`, `application/csp-report`, `application/reports+json` and
`application/scim+json`, the JSON media types of @koa/bodyparser. A body of another media type, such as a form, a text
or `application/merge-patch+json`, gets a 415 (`UnsupportedMediaTypeError`), rather than reaching the action as no body.
Any page can post a form to your server, with the cookies of its user, so a JSON action takes forms only where you opt
in: with `@Body({ options: { enableTypes: ['json', 'form'] } })` on Koa, and with a middleware that parses them, such as
`@UseBefore(express.urlencoded({ extended: false }))`, on Express. A body that a middleware already read, before
routing-controllers or in a `@UseBefore()`, is taken as that middleware left it on the request, the multipart body of an
action with uploads included; when it left none, the action answers a 500 whose error says so, rather than taking the
body for a missing one. A request without a body, such as a `POST` with `Content-Length: 0`, is not concerned. The other
actions parse text bodies on Express, and JSON and form bodies on Koa, and take any other body for a missing one.

Each parser has its limits, which differ between the drivers: express.json() and express.text() take bodies up to 100kb,
and @koa/bodyparser JSON up to 1mb and forms up to 56kb. A larger body gets a 413 (`PayloadTooLargeError`), in the
format of the action. The `bodyParser` option of the server sets the options of the parsers for every action, and the
`options` of `@Body()` and `@BodyParam()` for one action, over those of the server; the options of the body decorators
of an action are merged in the order of its parameters:

```typescript
import { Body, JsonController, Post } from '@kken94/routing-controllers';
import { createExpressServer } from '@kken94/routing-controllers/express';

@JsonController('/posts')
export class PostImportController {
  // On Koa: @Body({ options: { jsonLimit: '5mb' } }).
  @Post('/bulk')
  bulk(@Body({ options: { limit: '5mb' } }) post: NewPost) {
    return posts.create(post);
  }
}

const app = createExpressServer({
  controllers: [PostImportController, PostController],
  // On Koa: bodyParser: { jsonLimit: '1mb', formLimit: '100kb' }.
  bodyParser: { json: { limit: '1mb' }, text: { limit: '1mb' } },
});
app.listen(3000);
```

The values of a form are strings, and a form cannot tell one value from a list. In a body that came as a form,
urlencoded or multipart, a property that holds a list therefore takes a single value, such as the only checked box of a
group, as a list of one, as it does in [a query](#types-and-conversion). The other strings stay strings, unless
`@Type(() => Number)` or the like converts them. Inside an object of the form, a list of one is written
`address[tags][]=a`. JSON has lists, so in a JSON body a string stays one, and fails the rules of a list with a 400.

On Express, `bodyParser` holds the options of each parser: `json` for the JSON actions, `text` for the others. On Koa,
it holds the options of @koa/bodyparser, such as `jsonLimit`, `formLimit`, `textLimit` and `enableTypes`; a JSON action
still parses JSON only, whatever `enableTypes` the server gives, so that forms stay opt-in, action by action. A body
that a parser of the application already read, registered before routing-controllers, is taken as that parser left it,
within its own limits; on Koa, from `context.request.body`, or from `context.req.body`, where a platform such as Cloud
Functions leaves it.

A body that cannot be parsed gets a 400 (`BadRequestError`) in the format of the action, on both drivers: malformed
JSON, or a compressed body (`Content-Encoding: gzip`, `deflate` or `br`) that cannot be decompressed, such as a corrupt
or truncated one. A body in an encoding that the parser does not support gets a 415.

## The raw body

`@RawBody()` gives the bytes of the request body in a `Buffer`, for what parsing would lose: a signature, which covers
the bytes that the client sent, or a format that no parser reads, such as Protocol Buffers.

```typescript
import { Controller, OnUndefined, Post, RawBody } from '@kken94/routing-controllers';

@Controller('/measures')
export class MeasureController {
  @Post('/')
  @OnUndefined(204)
  receive(@RawBody({ required: true }) bytes: Buffer): void {
    logger.info(`Received ${bytes.length} bytes`);
  }
}
```

The [recipe of a webhook](recipes.md#how-do-i-check-the-signature-of-a-webhook) checks a signature.

The bytes are those that the client sent, once decompressed. A request without a body gives an empty `Buffer`, or a 400
with `required: true`. The value is neither converted nor validated: declare the parameter as a `Buffer` or a
`Uint8Array`, and read a text from the `Buffer` with `raw.toString('utf8')`.

Next to `@Body()`, `@BodyParam()` or a [custom decorator](extending.md#custom-parameter-decorators) that reads the body,
the body is parsed, refused and validated as it is without `@RawBody()`; an action that is not JSON also answers a 415
to a body that its parser does not take, rather than giving no bytes. Alone, `@RawBody()` parses nothing: it takes any
media type, a missing one included, and `request.body` holds the same bytes. Its limit is then the one of JSON bodies,
on every action: 100kb on Express and 1mb on Koa, unless the `bodyParser` option of the server or the `options` of the
decorator give another, such as `@RawBody({ options: { limit: '5mb' } })` on Express and
`@RawBody({ options: { jsonLimit: '5mb' } })` on Koa.

The bytes are also on the request of Node.js, as `rawBody`, for the `authorizationChecker` and the `@UseBefore()`
middlewares of the action, which run before the body is validated: `action.request.rawBody` on Express, and
`action.context.req.rawBody` on Koa. Only the actions with `@RawBody()` keep them.

What reads the body before the action must leave its bytes there, or its text: Cloud Functions does, and so does a
parser of yours with
`express.json({ verify: (request, _response, bytes) => Object.assign(request, { rawBody: bytes }) })`. When it kept
nothing, the action answers a 500, whose error says to register that middleware after the routes, or for other paths, or
to make it leave the bytes, since an empty `Buffer` would hide the body.

Some senders sign forms. `@RawBody()` alone takes them too, and `new URLSearchParams(raw.toString())` reads the fields.
To receive them through `@Body()` as well, enable forms on Koa with
`@Body({ options: { enableTypes: ['json', 'form'] } })`, and on Express attach a parser that leaves the bytes,
`@UseBefore(express.urlencoded({ extended: false, verify }))`, with the function `verify` above.

An action takes `@RawBody()` or uploads, not both: each of them reads the whole body.

## Uploads

Pass multer, which the Express driver calls for the actions with uploads:

```typescript
import multer from 'multer';
import { JsonController, Post, UploadedFile, UploadedFiles } from '@kken94/routing-controllers';
import { createExpressServer } from '@kken94/routing-controllers/express';

@JsonController('/profile')
class ProfileController {
  @Post('/avatar')
  avatar(@UploadedFile('avatar', { required: true }) avatar: Express.Multer.File) {
    return { name: avatar.originalname, size: avatar.size };
  }

  @Post('/photos')
  photos(@UploadedFiles('photos') photos: Express.Multer.File[]) {
    return { count: photos.length };
  }
}

createExpressServer({ controllers: [ProfileController], multer });
```

On Koa, pass @koa/multer the same way: `import multer from '@koa/multer'`, then `createKoaServer({ ..., multer })`. An
action with uploads stops the server at startup when the option is missing.

Uploads have limits by default: 10 MiB per file, one file per `@UploadedFile()` and ten per `@UploadedFiles()`, 100
fields that are not files, and as many parts as files and fields together. A request over a limit gets a 413
(`PayloadTooLargeError`), and the other errors of multer, such as a file in an unexpected field, a 400. A multipart body
that cannot be read, such as one that ends before its closing boundary or a content type without a boundary, is a 400
too (`BadRequestError`).

The names of the fields have limits too, since multer builds objects and lists from them: they nest 5 levels deep at
most (`fieldNestingDepth`, `a[b][c]` has 2), and their array indexes go up to 100 (`fieldArrayIndexLimit`). Without
them, a field such as `tags[4294967294]` makes a list of four billion places, which blocks the process for a minute when
the application walks it, as validation does. A field name over these limits gets a 400 (`BadRequestError`).

Change a limit for one parameter in its `options`, which go to multer, and lift it with `Infinity`:

<!-- not compiled: an action, shown without its controller class -->

```typescript
@Post('/video')
video(@UploadedFile('video', { options: { limits: { fileSize: 500 * 1024 * 1024 } } }) video: Express.Multer.File) {
  return { size: video.size };
}
```

`limits` may also be a function of the request, as multer allows: the defaults apply to what it returns.

To change them for every action, wrap the multer you pass. Its options already hold the limits of the action, so what
the wrapper sets wins:

```typescript
import multer from 'multer';
import { createExpressServer } from '@kken94/routing-controllers/express';

createExpressServer({
  controllers: [ProfileController],
  multer: (options?: multer.Options) =>
    multer({ ...options, limits: { ...options?.limits, fileSize: 50 * 1024 * 1024 } }),
});
```

Files are kept in memory, as multer does by default. For large files, give a disk storage in `options`, such as
`{ storage: multer.diskStorage({ destination: '/tmp/uploads' }) }`.

## Sessions and state

`@Session()` and `@SessionParam()` read the session that a session middleware sets: express-session on Express,
koa-session on Koa. Register it before the controllers:

```typescript
import express from 'express';
import session from 'express-session';
import { useExpressServer } from '@kken94/routing-controllers/express';

const secret = process.env.SESSION_SECRET;
if (secret === undefined) throw new Error('SESSION_SECRET is not set.');

const app = express();
app.use(session({ secret, resave: false, saveUninitialized: false }));
useExpressServer(app, { controllers: [CartController] });
```

```typescript
import Koa from 'koa';
import session from 'koa-session';
import { useKoaServer } from '@kken94/routing-controllers/koa';

const key = process.env.SESSION_KEY;
if (key === undefined) throw new Error('SESSION_KEY is not set.');

const app = new Koa();
app.keys = [key];
app.use(session(app));
useKoaServer(app, { controllers: [CartController] });
```

Without a session middleware, `@SessionParam()` answers a 500 whose error names the fix.

`@State()` reads Koa's `ctx.state`. Express has no state: `@State()` on an Express server stops it at startup.

The session and the state hold what your server put there, such as the user that an authentication middleware found:
they are not validated unless the parameter asks for it with `validate`, as in `@State('user', { validate: true })`. A
string is never read as JSON: it is given as it is, or converted to the type of the parameter, such as the text of a
`Date` that a session store gives back. A value that is already an instance of the class of the parameter, such as a
user that a cache shares between requests, is then validated as it is: it is never built anew, and never whitelisted, so
that the validation cannot delete its properties. The errors of their 400s leave out the values, which belong to the
server. A validated `@Session()` class needs `validate: { forbidNonWhitelisted: false }` under a server that forbids
what the classes do not declare: the session has fields of its own, such as `cookie`, which the whitelist then strips
from the instance that the action receives ([What validation never skips](validation.md#what-validation-never-skips)).
