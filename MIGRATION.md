# Migrating to routing-controllers 2.0

Two guides, each straight to 2.0: [from 0.11](#from-011), the original `routing-controllers`, and [from 1.x](#from-1x),
the earlier versions of `@kken94/routing-controllers`.

Some changes give no error, and answer clients in another way than before. These need your attention first:

| Look at                                           | Because now                                                                         | From      |
| ------------------------------------------------- | ----------------------------------------------------------------------------------- | --------- |
| clients that read the body of an error            | it has [another shape](#error-responses), and says nothing of an `Error` of yours   | 0.11      |
| clients that read the `errors` of a 400           | they have [the names that the client sent](#the-errors-of-a-validation)             | 0.11, 1.x |
| `@UseBefore()` middlewares that find the user     | they run [after the authorization](#the-order-of-a-request)                         | 0.11      |
| clients that send dates, forms, or lists          | some of them [get a 400 or a 415](#what-a-request-may-hold)                         | 0.11, 1.x |
| Koa applications with a `routePrefix`             | global middlewares run [under the prefix only](#koa)                                | 0.11      |
| the `authorizationChecker`                        | only `true` [allows a request](#the-order-of-a-request), not the user that it found | 0.11      |
| classes with `@ValidateNested()` or discriminator | a missing object and an unknown name [are a 400](#what-a-request-may-hold)          | 0.11, 1.x |

## From 0.11

This guide is for those who use the original [`routing-controllers`](https://github.com/typestack/routing-controllers),
up to 0.11.3. Three packages move together, and so does the framework, to Express 5 or Koa 3.

1. Check that you have Node.js 22.12 or later, and TypeScript 5.6 or later.
2. Uninstall the old packages first, with the framework, its modules and their types. npm stops with `ERESOLVE` when it
   finds Express 4 or Koa 2 next to the new packages:

   ```bash
   npm uninstall routing-controllers routing-controllers-openapi class-transformer class-validator class-validator-jsonschema

   # Express
   npm uninstall express multer @types/express @types/multer

   # Koa
   npm uninstall koa @koa/router koa-bodyparser @koa/multer multer @types/koa @types/koa__multer
   ```

3. Install the new ones, with the modules for uploads, CORS and sessions, which npm no longer installs for you.
   [Setup](docs/setup.md#installation) has those for Koa too:

   ```bash
   npm install @kken94/routing-controllers @kken94/class-transformer @kken94/class-validator reflect-metadata express
   npm install --save-dev @types/express

   # Uploads
   npm install multer && npm install --save-dev @types/multer
   ```

4. Change the imports to the `@kken94` packages, in your request and response classes too. What belongs to a framework
   comes from [an entry of its own](#imports).
5. Run [the script that finds the places](#find-the-places), and compare them with
   [the changes that give no error](#changes-that-give-no-error).
6. Follow the guides of the other two packages, whose decorators your classes use:
   [class-transformer](https://github.com/kKen94/class-transformer/blob/main/MIGRATION.md#from-05), then
   [class-validator](https://github.com/kKen94/class-validator/blob/main/MIGRATION.md#from-015). Each has a script too.
7. Compile, and settle [what the compiler finds](#what-the-compiler-finds).
8. Make `import 'reflect-metadata'` the first import of your entry file, and start the server.
   [It stops](#errors-when-the-server-starts) at each parameter, option and route to fix, and names the fix.
9. Run your tests, and look at the answers that your clients read.

### Find the places

Run this in the folder of your project. It changes nothing, and works for 0.11 and for 1.x. Where a title has no lines
below it, the script found nothing:

```bash
find_in() { grep -rn --include='*.ts' --exclude='*.d.ts' --exclude-dir=node_modules --exclude-dir=dist "$@" .; }
look() { printf '\n== %s\n' "$1"; find_in -E -e "$2"; }
q="[\"'\`]"

look 'Imports' "$q(routing-controllers(-openapi)?|class-(transformer|validator)(-jsonschema)?)(/[^\"'\`]*)?$q"
look 'Classes given as glob strings' "\*[^ ]*\.(\{|[cm]?[jt]s)"
look 'Options' 'cors: *(true|\{)|errorOverridingMap|(classToPlain|plainToClass)TransformOptions|defaultErrorHandler'
look 'Routes' "@(Get|Post|Put|Patch|Delete|Head|All)\($q([^/\"'\`]|[^\"'\`]*[?(*])"
look 'Base routes' "@(Json)?Controller\($q([^/\"'\`]|[^\"'\`]*(/$q|:))"
look 'Regular expression routes' '@(Get|Post|Put|Patch|Delete|Head|All)\(/'
look 'Authorization' 'authorizationChecker|currentUserChecker|RoleChecker'
look 'Middlewares before an action' '@UseBefore\('
look 'Interceptors' '@(Use)?Interceptor\('
look 'Error classes' 'extends [A-Za-z]*Error\b|setPrototypeOf|httpCode|toJSON\('
look 'Dates, booleans and numbers' '@(Param|QueryParam|HeaderParam|CookieParam|BodyParam)\(.*: *(Date|boolean|number)\b'
look 'Required bodies' '@Body\(.*required|paramOptions'
look 'Strict validation' 'forbidNonWhitelisted'
look 'Session and state' '@(State|Session|SessionParam)\('
look 'Uploads' '@UploadedFiles?\('
look 'Content types' '@ContentType\(|Content-Type'
look 'Answers written by hand' '@(Res|Ctx)\(|headersSent'
look 'Containers' 'useContainer|IocAdapter|getFromContainer'
look 'OpenAPI' 'routingControllersToSpec|@OpenAPI\(|@ResponseSchema\(|validationMetadatasToSchemas'
look 'Drivers and metadata' '(Express|Koa|Base)Driver|getMetadataArgsStorage'
look 'Handlers after the routes, and Koa middlewares' 'use(Express|Koa)Server\('
```

### Changes that give no error

The most common ones come first. "Before" is 0.11, and 1.x too where the text says so.

#### Error responses

The body of an error is a problem details object of [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html), sent as
`application/problem+json`. For `throw new NotFoundError('There is no such user.')`, 0.11 answered:

```json
{ "name": "NotFoundError", "message": "There is no such user.", "stack": "..." }
```

and 2.0 answers:

```json
{
  "type": "about:blank",
  "title": "Not Found",
  "status": 404,
  "detail": "There is no such user.",
  "name": "NotFoundError"
}
```

- Clients read the text in `detail`, no longer in `message`. It is left out when it only repeats the `title`.
- Any error that is no `HttpError`, a string or an object that you throw included, is
  `{ "type": "about:blank", "title": "Internal Server Error", "status": 500, "name": "InternalServerError" }`. Before,
  its message and all its fields went out. The 4xx errors of middlewares, such as those of passport, keep their status.
- The stack is in the body only with `development: true`. `NODE_ENV` does not change it.
- The other fields of your own error classes stay on the server. To send them, write a `toJSON()` that adds them:

  <!-- not compiled: a method, shown without its class -->

  ```typescript
  toJSON() {
    return { ...this.toProblemDetails(), orderId: this.orderId };
  }
  ```

- `toJSON()` counts for `HttpError` classes only. An `HttpError` whose code is not from 400 to 599 is a 500.
- The messages no longer quote the request: `Query parameter "limit" is required.`, without the URL and the value.
- Errors in text are the message of the `HttpError`, or its name, as `text/plain`. An empty message gives no `detail`.
- The errors without an action, such as those of global middlewares, are problem details when all the actions of the
  server are JSON, text when none is, and else what the `Accept` header prefers. They were text.
- A custom rule that throws is a 500, where it was a 400.
- An error response has none of the headers that the decorators of the action set, such as `@Header()`, and has
  `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.

To keep the old shape for your clients while they change, use an `errorFormatter`:

```typescript
import { createExpressServer } from '@kken94/routing-controllers/express';

export const app = createExpressServer({
  controllers: [UserController],
  errorFormatter: (error, action, response) => {
    if (typeof response.body !== 'object' || response.body === null) return response; // an error in text
    const { name, detail, title, errors } = response.body as Record<string, unknown>;
    // Keeps the headers of the error, such as WWW-Authenticate, but for the type of the problem details.
    const { 'Content-Type': _type, ...headers } = response.headers ?? {};
    return { status: response.status, headers, body: { name, message: detail ?? title, errors } };
  },
});
```

#### The errors of a validation

From 0.11 and from 1.x. The errors have the names and the values that the client sent, and each wrong item of a list has
an error of its own. For the body `{ "first_name": 1, "tags": ["a", 5] }` of this class

```typescript
import { Expose } from '@kken94/class-transformer';
import { IsString } from '@kken94/class-validator';

export class SignUp {
  @Expose({ name: 'first_name' })
  @IsString()
  firstName!: string;

  @IsString({ each: true })
  tags!: string[];
}
```

the `errors` were, in 0.11 with a `target` in each:

```json
[
  {
    "property": "firstName",
    "value": 1,
    "children": [],
    "constraints": { "isString": "firstName must be a string" }
  },
  {
    "property": "tags",
    "value": ["a", 5],
    "children": [],
    "constraints": { "isString": "each value in tags must be a string" }
  }
]
```

Now the `detail` is `Request body is invalid: first_name (isString), tags[1] (isString)`, and the `errors` are:

```json
[
  {
    "property": "first_name",
    "value": 1,
    "children": [],
    "constraints": { "isString": "first_name must be a string" }
  },
  {
    "property": "tags",
    "value": ["a", 5],
    "children": [
      {
        "property": "1",
        "value": 5,
        "children": [],
        "constraints": { "isString": "tags[1] must be a string" }
      }
    ]
  }
]
```

- A form that shows the `constraints` of a list under its field must read its `children` too. An error that has only
  `children` has no `constraints`: read `error.constraints ?? {}`.
- `validation: { propertyPath: property => [property] }` gives the names of the classes again.
- The first 1,000 wrong values are reported: `validation: { maxErrors }` changes the limit. Of a `schema`, the first
  1,000 issues are, up to 100,000 characters, and the `issues` of the error have them all.
- From 0.11: the error is a `ParamValidationError`, no longer named `BadRequestError`, which it still extends. Its text
  was `Invalid body, check 'errors' property for more info.`
- From 0.11: `validation: { validationError: { target: true } }` gives the `target` again. The errors of the headers,
  the cookies, the session and the state have no values, unless the `validate` option of the parameter gives them back.
- From 0.11: a required body that was not sent is a `ParamRequiredError`, without `errors`. With
  `@Body({ required: false })` each field has its error, as before.

#### What a request may hold

From 0.11 and from 1.x:

| The client sends                                                 | Before                                | In 2.0                                                                 |
| ---------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------- |
| no object where `@ValidateNested()` expects one                  | accepted                              | a 400: `@IsOptional()` accepts it                                      |
| an unknown discriminator, or none                                | an instance of the base class         | a 400 that lists the names: a `fallback` accepts it                    |
| one value for a list, in a form or a renamed parameter           | a string that `each` did not look at  | a list of one                                                          |
| one value for a list, in a JSON body                             | a string that `each` did not look at  | a 400                                                                  |
| `?page_size=5` for a renamed number                              | a 400                                 | the number 5                                                           |
| `?page[size]=5` for `@Expose({ path })`                          | not read                              | the number 5                                                           |
| digits for a `bigint`                                            | the string, or a number in a class    | the `bigint`, and a 400 for any other text                             |
| a value for a property that no request can fill                  | a 400 when the property had rules     | its rules [do not run](docs/validation.md#what-validation-never-skips) |
| the key of an excluded property, or `firstName` for `first_name` | accepted                              | with `forbidNonWhitelisted`, [a 400][untaken]                          |
| `?author=<id>` for an object that a `@Transform()` makes         | a 400: it was read as JSON            | the function [gets the text][library-values]                           |
| `{}` or `[]` for a required body                                 | 1.x: a `ParamRequiredError`           | validated: check that it holds what you need                           |
| an object to a `@Body()` of a `string`, a number or a `string[]` | the object                            | a 400                                                                  |
| no body to a `@Body()` of a list, a `string` or a number         | `{}`, or `[{}]` for a list of a class | `[]`, `''` or `undefined`                                              |

[untaken]: https://github.com/kKen94/class-validator/blob/main/MIGRATION.md#keys-that-the-class-does-not-take
[library-values]: docs/validation.md#values-of-other-libraries

A body that a middleware read before the action, and did not keep, is a 500 that names the cause, where it was `{}`:
register that middleware after the routes, or for other paths.

A JSON text that your server keeps in the session or the state is given as it is, where a parameter of a class, or of an
object, parsed it: store the object, or call `JSON.parse()`.

From 0.11:

| The client sends                                     | Before                           | In 2.0                                                    |
| ---------------------------------------------------- | -------------------------------- | --------------------------------------------------------- |
| a date alone, such as `2026-12-16`, for a `Date`     | midnight in UTC                  | a 400: declare it as a `string`                           |
| a date without an offset                             | a time in the zone of the server | a 400: send `2026-12-16T10:00:00Z`                        |
| `0x10` or `Infinity` for a `number`                  | 16, `Infinity`                   | a 400: a finite decimal number only                       |
| an empty string for a `boolean`                      | `true`                           | a 400, but in the query string, where `?debug` is true    |
| a repeated parameter, `?limit=1&limit=2`             | a list                           | a 400, unless the type is an array or `isArray` is `true` |
| an object, such as `?name[$ne]=x`, for a `string`    | the object                       | a 400, also among the items of a list                     |
| `123` for a `string` of `@BodyParam()`               | the number                       | a 400                                                     |
| a list, such as `[{}]`, for a class                  | the list, not validated          | a 400                                                     |
| a form, or another type, to a `@JsonController()`    | Koa: read; Express: no body      | a 415: [forms opt in](docs/parameters.md#request-bodies)  |
| a file over 10 MiB, or more than ten for a parameter | accepted                         | a 413: [change the limits](docs/parameters.md#uploads)    |
| a value nested over 64 levels                        | a 500                            | a 400                                                     |

- `?filter[name]=Ada` is an object only with the extended parser, which Express 5 no longer uses:
  [set it](docs/parameters.md#query-strings) on your own application.
- Koa and Express have the limits of their body parsers, 1mb and 100kb for JSON: the new option `bodyParser` sets them
  for every action.
- `@BodyParam('constructor')` and the like no longer read the prototype of the body.
- A multipart body that cannot be read, and on Koa a body that cannot be decompressed, is a 400, where it was a 500. An
  upload over a limit is a 413, and another fault of an upload a 400.
- A 400 for a query given several times to a parameter with a class is gone: each value is parsed and validated.
- `@State()` is no longer validated, unless it asks: `@State('user', { validate: true })`.
- `whitelist` never deletes the properties of an object of your application, such as a cached user in the session, and
  the conversions no longer change `request.query` and the like.
- `defaults.paramOptions.required` holds for its own server only, no longer for the other servers of the process.
- `required` holds for custom decorators, and for the ones without a name, such as `@QueryParams()`.
- Code of yours that calls `plainToInstance()` or `validate()` on what a client sent, such as the message of a
  WebSocket, must catch `MaxDepthExceededError` and `ValidationDepthExceededError`.

#### The order of a request

- The middlewares of `@UseBefore()` run after the body parser, the authorization and the uploads. Move one that sets
  `request.user` for a checker to a global middleware, or into the checker.
- Only `true`, or a promise of `true`, from the `authorizationChecker` allows a request. Before, any truthy value did,
  such as the user that it found.
- An omitted or empty list of `controllers`, `middlewares` or `interceptors` registers nothing. It registered every
  decorated class.
- The routes are in the order of the `controllers` list, no longer in that of the imports.
- After an action answered, the request ends. What your application registers after the routes, such as a 404 handler,
  sees only the requests that no action answered, and no longer needs to check `headersSent`.
- From 0.11 and from 1.x: all the interceptors of an action run in one order, by priority. For equal ones the global
  come first, in the order of the list. A global interceptor with a negative priority runs after the others, and
  `@UseInterceptor()` keeps the priority of the class.
- Inherited actions have the parameters, middlewares, interceptors and responses that the base class declares. Before,
  they lost them: an `@Authorized()` or a `@UseBefore()` of a base class now applies.
- On Express, the error middlewares of your application run before the default handler, and can answer. The default
  handler no longer calls `next`, nor closes the connection.
- An `HttpError` that a middleware passes to `next` on Express, or throws on Koa, is answered with its status.
- From 0.11 and from 1.x: on Express the `after` middlewares run after binary data and streams too.
- The container receives the action for the middlewares too, and is asked on each request.

#### What goes out

From 0.11 and from 1.x:

- An action that returns an async iterable sends its values, where it sent `{}`. An object with data of its own that is
  an async iterable too, such as a page of an API client, may then fetch every page: return `page.data`.
- An `ObjectId`, a decimal or a date of a library goes out as its `toJSON()` writes it, and a `bigint` as the text of
  its digits, where both were a 500 or internal fields.
- `@Header('Content-Type', ...)` means the same as `@ContentType()`, and decides whether a string is sent as JSON.
- An action of a `@JsonController()` with `@ContentType('text/csv')` answers its errors as problem details, and reads
  JSON bodies only.
- Under NDJSON, JSON Lines and `application/json-seq` a string goes out as it is, and an action of a `@Controller()`
  answers its errors in text. Under `text/event-stream` a list or an object is a 500: return an async iterable.
- On Express, a `HEAD` request for a stream, and a stream with a 204, are answered at once.

From 0.11:

- Bytes and streams without a `@ContentType()` are `application/octet-stream` on Express too.
- `createExpressServer` no longer sends `X-Powered-By`.
- `@Redirect('/users/:id')` encodes the values, and is a 500 when one is missing. It has the 3xx status of
  `@HttpCode()`, else a 302.
- `null` is a 204, or the status of `@OnNull()`, whatever `@HttpCode()` says. On Express, a `@Render()` action that
  returns `null` sends its page.
- On Express, a result with a `pipe()` method that is no stream goes out as JSON.
- A stream that fails before its first byte is a 500, where it stopped the process. After it, the response is cut, and
  the new option `onLateError` receives the error.
- An action that wrote its answer through `@Res()` is left alone, where returning `undefined` stopped the process.

#### Koa

- The global middlewares run only for the paths under the `routePrefix`, as on Express. Move what the other paths need
  to the application, with `app.use()` before `useKoaServer()`.
- The body is parsed only for the actions that read it: a route of your own needs a body parser.
- A string that a JSON action returns is JSON, with its quotes, also in the `context.body` that an `after` middleware
  reads. `null` is the JSON `null` when its status has a body, and `undefined` an empty body.
- `createKoaServer` answers the requests that no route matches in the format of the other errors: a 404, 405 or 501.
- The errors of all the middlewares go through the error handling of the library, no longer to that of Koa.
- A strict router answers `@Get('/')` in `@Controller('/users')` at `/users/`, no longer at `/users`.
- The text types of `@ContentType()` have their charset, and a parameter of the route that is not valid percent-encoding
  is a 400.

#### Express

- The requests that no action answers get the 404 of Express, in HTML: register
  [`notFoundHandler()`](docs/errors.md#errors-that-no-action-answers) after the routes for problem details.
- With `createExpressServer`, the errors that the router of Express raises, such as a malformed percent-encoding, are
  answered as the others, no longer in HTML.

#### Slashes and prefixes

- `@Controller('users')` gets its leading slash: under the prefix `/api` it answers `/api/users`, no longer `/apiusers`.
- `@Get('/list')` in `@Controller('/users/')` answers `/users/list`, no longer `/users//list`. `@Get()` there is still
  `/users/`.
- No regular expression route answers a path glued to the prefix: under `/api`, `@Get(/(?:users|posts)/)` answers
  nothing, and `@Get(/\/(?:users|posts)/)` answers `/api/users`.
- `routePrefix` is put in order: `api/v1` and `/api/v1/` mean `/api/v1`.

### What the compiler finds

#### Imports

| In 0.11                                                                      | In 2.0                                                                           |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `createExpressServer`, `useExpressServer`, `ExpressDriver`, their interfaces | from `@kken94/routing-controllers/express`                                       |
| `createKoaServer`, `useKoaServer`, `KoaDriver`, `KoaMiddlewareInterface`     | from `@kken94/routing-controllers/koa`                                           |
| everything of routing-controllers-openapi                                    | from `@kken94/routing-controllers/openapi`                                       |
| `RoutingControllersOptions` with `cors`, `multer` or `bodyParser`            | `ExpressServerOptions` from the entry `/express`, `KoaServerOptions` from `/koa` |
| `JSONSchema` and the rest of class-validator-jsonschema                      | from `@kken94/class-validator/json-schema`: [its changes][json-schema]           |
| the rest                                                                     | from `@kken94/routing-controllers`                                               |
| deep imports, such as the classes of `error/`                                | from the root: the build folders are closed                                      |

[json-schema]: https://github.com/kKen94/class-validator/blob/main/MIGRATION.md#from-class-validator-jsonschema

#### Names and types

- `action.request`, `action.response` and `action.context` are `unknown`: cast them, as `(action.request as Request)`,
  in checkers, interceptors, containers and custom decorators.
- `classToPlainTransformOptions` is `instanceToPlainOptions`, `plainToClassTransformOptions` is
  `plainToInstanceOptions`, and an `errorFormatter` takes the place of `errorOverridingMap`. JavaScript code gets a
  `TypeError` when the server starts.
- `controllers`, `middlewares` and `interceptors` take classes only, no strings.
- `cors: true` and `cors: { ... }` are `cors: cors({ ... })`, with the module `cors` or `@koa/cors` that you import. The
  option `multer` takes the module in the same way.
- `IocAdapter` is `IocContainer`. Its `get(cls, action?)` may return `undefined`, and the library then makes the
  instance: the option `fallback` is gone. Cast the class to the constructor that you call. `getFromContainer` is gone.
- `RoleChecker` and `@Authorized(CheckerClass)` are gone: roles are strings, for the `authorizationChecker`.
- `InvalidParamError` is `ParamNormalizationError`.
- The errors take other arguments: `AuthorizationRequiredError(message?, options?)` and
  `AccessDeniedError(message?, options?)`, `ParamRequiredError(param, options?)`,
  `ParamNormalizationError(name, type, options?)` and `ParameterParseJsonError(name, options?)`.
- `options` of `@Body()` and of the uploads is an `object`, no longer `any`, and the functions of
  `createParamDecorator()` return `unknown`.
- The server factories return `Application` and `Koa`, no longer `any`.
- The decorators have the types `ClassDecorator`, `MethodDecorator` and the like, no longer `Function`.
- `createExecutor()` has no type parameter.
- `Object.setPrototypeOf` in your error classes can go. `name` is no own field of an error any more, so
  `JSON.stringify(error)` leaves it out.

### Errors when the server starts

The server stops, and names what is wrong and the fix, for:

- a parameter whose type is unknown: reflect-metadata is missing or late, the class came with `import type`, or the type
  is an interface or a union: see [the type option](docs/parameters.md#the-type-option);
- a route in the syntax of 0.11, such as `/:id?`, or without its slash, one at a time: see [Routes](#routes);
- a class without rules, which 0.11 let through: `forbidUnknownValues` is on, the default of class-validator. Give the
  class its rules, or `validate: false` to the parameter;
- a glob string, or a class without the decorator of its list. A function
  [loads the classes of a folder](docs/recipes.md#how-do-i-load-all-the-controllers-of-a-folder);
- `@Authorized()` without an `authorizationChecker`, `@CurrentUser()` without a `currentUserChecker`, uploads without
  `multer`, and `@State()` on Express;
- `@Param()` with a class, `classTransformer: false` with a validated class, `whitelist` alone with
  `transformRequest: false`, and `forbidNonWhitelisted` for a class of headers, cookies or the session;
- a decorator in the wrong place, a status outside 100 to 999, and a decorator compiled without
  `experimentalDecorators`.

#### Routes

Routes follow path-to-regexp 8, as those of Express 5. The
[guide of Express](https://expressjs.com/en/guide/migrating-5.html) lists its other changes.

| In 0.11                                     | In 2.0                                                                 |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| `/users/:id?`                               | `/users{/:id}`, with `@Param('id', { required: false })`               |
| `/files/*`                                  | `/files/*path`                                                         |
| `/:id(\\d+)`                                | `/:id` with `id: number`: anything else is a 400                       |
| the same, when another route takes the rest | `/^\/(?<id>\d+)$/`, which the [OpenAPI document](#openapi) leaves out  |
| `@Get('list')`                              | `@Get('/list')`: it answered `/userslist`, and now stops the server    |
| `@Controller('api/users')`                  | `@Controller('/api/users')`                                            |
| `@Get(/^users$/)`                           | `@Get(/^\/users$/)`                                                    |
| `@Get(/…/)` in `@Controller('/users/:id')`  | the parameter in the expression: `/^\/(?<id>\d+)\/posts$/` in `/users` |

### OpenAPI

For those who use routing-controllers-openapi 5. `routingControllersToSpec()` takes the options of the server:

```typescript
import { routingControllersToSpec } from '@kken94/routing-controllers/openapi';

// Before: routingControllersToSpec(getMetadataArgsStorage(), serverOptions, { info, components: { schemas } })
const document = routingControllersToSpec(serverOptions, {
  document: { info: { title: 'Shop', version: '1.0.0' } },
});
```

- The schemas come from the classes that the routes use: `validationMetadatasToSchemas()` is not needed. More classes go
  in `schemas.classes`.
- The document is OpenAPI 3.1. For 3.0, and for Amazon API Gateway,
  [convert it](docs/openapi.md#converting-to-openapi-30).
- It describes the problem details of the errors, cookies, `@Params()` and inherited actions, and leaves out `@All()`
  and regular expression routes, which `onSkip` receives.
- `@OpenAPI({ ... })` merges key by key, and a list replaces a list, but for `parameters`, merged by `in` and `name`. It
  applies after `@ResponseSchema()`. A function receives `(operation, route)`, whose `route.action` is the action.
- `@ResponseSchema(String)` is `{ type: 'string' }`, and an empty name is a `TypeError`. The default description is the
  reason phrase of the status, such as `OK`.
- Security comes from the new option `authorized`.
- The module does not import reflect-metadata: load it before the module that makes the document, as for the server.
- An action route without its slash, and a parameter without a type, throw the errors that stop the server.
- `OpenAPIParam` is `OperationPatch`, `IRoute` is `OpenApiRoute`, the types of openapi3-ts are `OpenApiDocument`,
  `OperationObject` and the like, and `JsonSchema` comes from `@kken94/class-validator/json-schema`. `getSpec`,
  `parseRoutes` and the other parts are gone: the options `operation` and `operationId` take their place.
- Paths have the slashes of the routes: `/users/list` where they had `/users//list`. A path parameter has no `pattern`.
- Uploaded files also have `contentMediaType`.

### Drivers of your own

- `new ExpressDriver(app?, { cors, multer, bodyParser })` and `new KoaDriver(koa?, router?, { ... })` take the modules:
  nothing is loaded by name. `createExecutor()` throws for one of these options that the driver did not get.
- `ActionMetadata.appendBaseRoute(prefix, route)` is `action.fullRouteWithPrefix(prefix)`. `appendParams` and
  `methodOverride` are gone, and so is `MiddlewareMetadata.instance`.
- `processJsonError`, `processTextError` and `merge` of `BaseDriver` are gone: `errorResponse()` builds an answer. Its
  fields have the names of the options: `instanceToPlainOptions`, `plainToInstanceOptions` and `errorFormatter`.
- `app` is `unknown`, optional metadata fields have optional types, and a decorator that reads a whole object has no
  `name`.
- `getMetadataArgsStorage()` gives read-only arrays: `reset()` empties them.
- `filter*ForClasses()` take `readonly AnyClass[]`, `ActionMetadata.bodyExtraOptions` is an `object`, and
  `ErrorHandlerMetadataArgs` and the response handler type `error-code` are gone.
- The function of a custom decorator in the metadata receives `(action, value?)`.
- [The changes from 1.x](#drivers-and-metadata) apply too.

## From 1.x

1. Still on 1.x, run
   [the script of class-validator](https://github.com/kKen94/class-validator/blob/main/MIGRATION.md#conditions-of-subclasses)
   in your entry file, after the import of your controllers. It prints the optional properties that a subclass will make
   required.
2. Install the three packages with one command. Each asks for the others at 2.0, and npm stops with `ERESOLVE`
   otherwise:

   ```bash
   npm install @kken94/routing-controllers@2 @kken94/class-transformer@2 @kken94/class-validator@2
   ```

   `npm ls @kken94/routing-controllers @kken94/class-transformer @kken94/class-validator` must show no 1.x: the server
   refuses a class that 1.x decorated, by its name.

3. Follow the guides from 1.x
   [of class-transformer](https://github.com/kKen94/class-transformer/blob/main/MIGRATION.md#from-1x), then
   [of class-validator](https://github.com/kKen94/class-validator/blob/main/MIGRATION.md#from-1x).
4. Run [the script that finds the places](#find-the-places). Compare them with
   [the errors of a validation](#the-errors-of-a-validation), [what a request may hold](#what-a-request-may-hold),
   [the order of a request](#the-order-of-a-request) and [what goes out](#what-goes-out), where "from 1.x" is written.
5. Compile, start the server, and run your tests.

### Response validation and the OpenAPI document

- `responseValidation` reads the names that go out, and does not check what stays out. A right result with a renamed or
  excluded property was a 500.
- `responseValidation` no longer gives a missing property the default of its class: it is an error when the property is
  required, and none when it is optional.
- The OpenAPI document follows the groups, the versions and the naming policy of the server. It had the properties and
  the rules of every group.
- A property with an initializer, such as `quantity = 1`, is optional in a request, with its `default`. A class that
  serves a request and a response has two schemas, `Item` and `ItemOutput`: a client generated from the document has a
  type for each.

### What stops the server from 1.x

- A class without its decorator in `controllers`, `middlewares` or `interceptors`, which was ignored: leave out the
  services and the base classes.
- A middleware whose `use`, or an interceptor whose `intercept`, is missing or a field that holds a function. A global
  middleware with such a field never ran: write a method.
- A value that is no class and no function in `@UseBefore()`, `@UseAfter()` and `@UseInterceptor()`.
- A priority of `@Interceptor()` that is no finite number, such as `NaN`.
- A discriminator without classes, and two properties to which the naming policy gives one name.

### Drivers and metadata

- `checkResponse(result, action, options)` takes the `Action` of the request last: a driver that calls or overrides it
  passes it on.
- `getParamFromRequest()` returns `undefined` for a missing body: `{}` counts as sent.
- `openValues()` opens an async iterable as a stream of bytes, and gives `undefined` for any other result. `jsonText()`
  gives the JSON of each of its values.
- The parameters of `@RawBody()` have the type `raw-body`: give the bytes, or refuse it in `findParamProblem()`.
- `InterceptorMetadata.priority` is always a number.
- Nothing read `enableValidation` and `validationOptions` of `BaseDriver`, `isTargetObject` of `ParamMetadata`, nor
  `global` in the metadata of interceptors: they are gone. `ParamMetadata.validatorOptions` has the options of each
  validation.
- The key of the shared metadata ends in `.v2`: read it with `getMetadataArgsStorage()`, which needs no key.
