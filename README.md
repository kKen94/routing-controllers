# routing-controllers

[![CI](https://github.com/kKen94/routing-controllers/actions/workflows/continuous-integration-workflow.yml/badge.svg)](https://github.com/kKen94/routing-controllers/actions/workflows/continuous-integration-workflow.yml)
[![npm version](https://img.shields.io/npm/v/@kken94/routing-controllers)](https://www.npmjs.com/package/@kken94/routing-controllers)

Write the routes of an Express or Koa application as classes, with decorators on their methods and parameters. The
parameters arrive converted and validated, and what the methods return becomes the response.

> This is a maintained fork of [typestack/routing-controllers](https://github.com/typestack/routing-controllers), from
> its release 0.11.3, for current TypeScript and Node.js: Express 5 and Koa 3, ESM and CommonJS builds, a request
> pipeline where each error has one owner, validation that no setting skips silently, and OpenAPI 3.1 generation, folded
> in from [routing-controllers-openapi](https://github.com/epiphone/routing-controllers-openapi). See the
> [changelog](https://github.com/kKen94/routing-controllers/blob/main/CHANGELOG.md) for the changes, and the
> [migration guide](https://github.com/kKen94/routing-controllers/blob/main/MIGRATION.md) for the steps from 1.x and
> from 0.11.
>
> It is published on npm as [`@kken94/routing-controllers`](https://www.npmjs.com/package/@kken94/routing-controllers).
> The original work is by the
> [TypeStack contributors](https://github.com/typestack/routing-controllers/graphs/contributors), and the OpenAPI
> generation by Aleksi Pekkala and the contributors of routing-controllers-openapi.

## Table of contents

- [What is routing-controllers](#what-is-routing-controllers)
- [Installation](#installation)
  - [Requirements](#requirements)
  - [Decorators and reflect-metadata](#decorators-and-reflect-metadata)
  - [Compilers and runtimes](#compilers-and-runtimes)
  - [Entry points](#entry-points)
- [Creating a server](#creating-a-server)
  - [Express](#express)
  - [Koa](#koa)
  - [Options](#options)
  - [CORS](#cors)
  - [In production](#in-production)
- [Controllers](#controllers)
  - [Routes](#routes)
  - [Route order and the prefix](#route-order-and-the-prefix)
  - [Base routes and slashes](#base-routes-and-slashes)
  - [Strict routers](#strict-routers)
  - [The request and the response](#the-request-and-the-response)
- [Parameters](#parameters)
  - [Types and conversion](#types-and-conversion)
  - [The type option](#the-type-option)
  - [Required parameters](#required-parameters)
  - [Query strings](#query-strings)
  - [Request bodies](#request-bodies)
  - [The raw body](#the-raw-body)
  - [Uploads](#uploads)
  - [Sessions and state](#sessions-and-state)
- [Responses](#responses)
  - [Status codes](#status-codes)
  - [Headers, redirects and templates](#headers-redirects-and-templates)
  - [Streams, async iterables and binary data](#streams-async-iterables-and-binary-data)
  - [Server-sent events](#server-sent-events)
- [Middlewares](#middlewares)
  - [Global middlewares](#global-middlewares)
  - [Middlewares of controllers and actions](#middlewares-of-controllers-and-actions)
  - [The order of a request](#the-order-of-a-request)
- [Interceptors](#interceptors)
- [Errors](#errors)
  - [HTTP errors](#http-errors)
  - [Error responses](#error-responses)
  - [Errors that no action answers](#errors-that-no-action-answers)
  - [Development mode](#development-mode)
  - [Shaping error responses](#shaping-error-responses)
  - [Errors after the response started](#errors-after-the-response-started)
  - [Error middlewares](#error-middlewares)
  - [Startup errors](#startup-errors)
- [Validation](#validation)
  - [One of several classes](#one-of-several-classes)
  - [Validation errors](#validation-errors)
  - [What validation never skips](#what-validation-never-skips)
  - [Standard Schema](#standard-schema)
  - [Validating responses](#validating-responses)
- [Transforming parameters and results](#transforming-parameters-and-results)
  - [Names in requests and responses](#names-in-requests-and-responses)
  - [Reading the request in a transform or a rule](#reading-the-request-in-a-transform-or-a-rule)
  - [Values of other libraries](#values-of-other-libraries)
- [Authorization](#authorization)
  - [The current user](#the-current-user)
- [Inheritance](#inheritance)
- [Using a service container](#using-a-service-container)
- [Custom parameter decorators](#custom-parameter-decorators)
- [OpenAPI](#openapi)
  - [OpenAPI options](#openapi-options)
  - [Merge rules](#merge-rules)
  - [Response schemas](#response-schemas)
  - [Converting to OpenAPI 3.0](#converting-to-openapi-30)
  - [Importing into Amazon API Gateway](#importing-into-amazon-api-gateway)
  - [OpenAPI limits](#openapi-limits)
- [Differences between the drivers](#differences-between-the-drivers)
- [Extension points](#extension-points)
  - [The action of a request](#the-action-of-a-request)
  - [Drivers](#drivers)
  - [Metadata](#metadata)
- [Decorators reference](#decorators-reference)
- [Development](#development)
- [Release notes](#release-notes)

## What is routing-controllers

A controller is a class whose methods answer requests. Decorators give each method its route, and each parameter its
value from the request:

```typescript
import 'reflect-metadata';
import { IsEmail, Length } from '@kken94/class-validator';
import { Body, Get, HttpCode, JsonController, NotFoundError, Param, Post } from '@kken94/routing-controllers';
import { createExpressServer } from '@kken94/routing-controllers/express';

class NewUser {
  @Length(1, 50)
  name!: string;

  @IsEmail()
  email!: string;
}

interface User {
  id: number;
  name: string;
  email: string;
}

@JsonController('/users')
class UserController {
  private readonly users = new Map<number, User>();

  @Get('/:id')
  getOne(@Param('id') id: number): User {
    const user = this.users.get(id);
    if (user === undefined) throw new NotFoundError('There is no such user.');
    return user;
  }

  @Post('/')
  @HttpCode(201)
  create(@Body() input: NewUser): User {
    const user = { id: this.users.size + 1, name: input.name, email: input.email };
    this.users.set(user.id, user);
    return user;
  }
}

createExpressServer({ controllers: [UserController] }).listen(3000);
```

`GET /users/1` converts `1` to a number and answers with the user as JSON. `POST /users` builds a `NewUser` from the
body and validates it with `@kken94/class-validator`, so the action only ever sees a valid one. A body with
`"email": "ada"` gets a 400 that says what failed, in the problem details of
[RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html):

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "Request body is invalid: email (isEmail)",
  "name": "ParamValidationError",
  "errors": [
    {
      "property": "email",
      "value": "ada",
      "children": [],
      "constraints": { "isEmail": "email must be an email" }
    }
  ]
}
```

## Installation

```bash
npm install @kken94/routing-controllers @kken94/class-transformer @kken94/class-validator reflect-metadata
```

Then the framework, with its types:

```bash
# Express
npm install express
npm install --save-dev @types/express

# Koa
npm install koa @koa/router @koa/bodyparser
npm install --save-dev @types/koa
```

The other modules are needed only by the features that use them:

| Feature                                       | Express                              | Koa                                      |
| --------------------------------------------- | ------------------------------------ | ---------------------------------------- |
| [Uploads](#uploads)                           | `multer`, with `@types/multer`       | `@koa/multer`, with `@types/koa__multer` |
| [CORS](#cors)                                 | `cors`, with `@types/cors`           | `@koa/cors`, with `@types/koa__cors`     |
| [Sessions](#sessions-and-state)               | `express-session`, with its `@types` | `koa-session`                            |
| [Templates](#headers-redirects-and-templates) | a view engine set with `app.set()`   | a renderer such as `@koa/ejs`            |

multer, @koa/multer, cors, @koa/cors and express-session are optional peer dependencies, which set the versions the
package works with, and so are @types/express 5 and @types/koa 3, whose types the declarations of the driver entries
name: npm refuses @types/express 4 (ERESOLVE). The other type packages, koa-session and the renderers are dependencies
of the application alone. npm installs none of them by itself, and the package loads none of them by name: the
application imports them and passes them through the [options](#options).

The three `@kken94/` packages go together: version 2 of this one needs version 2 of the other two, so upgrade them in
one command. Coming from routing-controllers 0.11, uninstall it first, with class-transformer, class-validator and the
framework: npm refuses the new packages next to Express 4 or Koa 2. Then change your imports to the `@kken94/` packages.
The [migration guide](https://github.com/kKen94/routing-controllers/blob/main/MIGRATION.md) has the commands and the
other changes. The features of routing-controllers-openapi are part of this package, in
[`@kken94/routing-controllers/openapi`](#openapi).

Your classes must import their decorators from `@kken94/class-validator` and `@kken94/class-transformer`. The original
`class-validator` and `class-transformer` keep their rules in stores of their own, which this package does not read: a
class decorated through them is not validated, and the server stops at startup because the class has no rules.

### Requirements

- Node.js 22.12 or later. The code targets ES2022.
- TypeScript 5.6 or later, for the type declarations, with the decorator settings below.
- Express 5, or Koa 3 with @koa/router 15 or 16 and @koa/bodyparser 6.
- @kken94/class-transformer 2 and @kken94/class-validator 2. An application has one major version of each of the three
  packages: they read what the decorators declared for a class, and refuse a class that another major version decorated,
  with an error that names it.

Each peer range starts above the known security advisories of its package: @koa/router 15.7.2, koa 3.3.1 and multer
2.5.0 are the releases that fix the latest ones. npm installs the dependencies of the framework with it, so keep them
patched too: Express 5.1 accepts body-parser from 2.2, and the latest advisory of body-parser is fixed in 2.4.0 (October
2026). `npm audit` in your application lists what needs an update.

The package has an ESM build for `import` and a CommonJS build for `require`. Both keep the metadata of the decorators
and the container in one place on `globalThis`, as plain data that each build reads with code of its own, and they share
the identity of the error classes, so an application that loads both builds still has one library: a controller
decorated through one build is served by the other, and `instanceof` recognizes the errors of either build. Two installs
of 2.x share them in the same way: see [Metadata](#metadata).

### Decorators and reflect-metadata

The decorators are those of TypeScript's `experimentalDecorators`, with the types that `emitDecoratorMetadata` records,
which tell routing-controllers the type of each parameter:

```json
{
  "compilerOptions": {
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true
  }
}
```

The recorded types are read through reflect-metadata. Make it the first import of the file that starts your application,
before any module that declares a controller:

```typescript
import 'reflect-metadata';
```

or load it before the application with `node --import reflect-metadata`. routing-controllers never imports it itself.

When it is missing, or loaded after the controllers, the types are unknown, and the server stops at startup, as the
[OpenAPI generator](#openapi) does, with an error that names each parameter concerned and the fix:

```text
ParamConfigurationError: 1 parameter of the controllers cannot be handled:
- PostController.list, parameter 0 (@QueryParam('page')): reflect-metadata is not loaded, so the type of the parameter is unknown: install it and make `import 'reflect-metadata'` the first import of the entry file, or give the decorator `{ type }`.
```

The same happens with a compiler that does not emit decorator metadata: enable it, or give each such parameter its
[type](#the-type-option). A decorator applied as a standard decorator, without `experimentalDecorators`, throws a
`TypeError` that names the setting.

The classes that `@QueryParams()`, `@HeaderParams()`, `@CookieParams()` and `@Params()` read need the recorded types of
their properties too, since the strings of the request are converted to them. A module of such a class evaluated before
reflect-metadata, while the controllers come after it, records no type for its properties. When the class has rules of
class-validator, the server then stops at startup and names the class. The `type` option of the parameter names the
class, and cannot give the types of its properties.

### Compilers and runtimes

Decorators run in the JavaScript that a compiler emits for them, and the compilers differ:

- `tsc` compiles `experimentalDecorators` and records the declared types with `emitDecoratorMetadata`. swc does both
  with its `legacyDecorator` and `decoratorMetadata` settings.
- esbuild, and the tools built on it such as tsx, compile `experimentalDecorators` but record no declared types: give
  each parameter its [type](#the-type-option), which the startup check asks for. The properties of the classes of
  `@QueryParams()` and the like then receive the strings of the request unconverted.
- The type stripping of Node.js, which runs `.ts` files without compiling them, cannot run decorators: a decorated class
  is a syntax error there.

routing-controllers needs `experimentalDecorators`: parameter decorators have no counterpart among the standard
decorators, which follow the TC39 proposals for decorators and for decorator metadata, at Stage 2.7 in December 2026.

### Entry points

| Import                                | What it holds                                                                                                                                        |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kken94/routing-controllers`         | The decorators, the errors, `useContainer`, `createParamDecorator`, the metadata and the driver API (`BaseDriver`, `createServer`, `createExecutor`) |
| `@kken94/routing-controllers/express` | `createExpressServer`, `useExpressServer`, `createExpressRouter`, `ExpressDriver`, `notFoundHandler`, `getResponseBody` and the Express interfaces   |
| `@kken94/routing-controllers/koa`     | `createKoaServer`, `useKoaServer`, `KoaDriver` and `KoaMiddlewareInterface`                                                                          |
| `@kken94/routing-controllers/openapi` | `routingControllersToSpec`, `@OpenAPI` and `@ResponseSchema`                                                                                         |

The root entry loads no framework, and each driver entry loads its own framework only, so an Express application never
loads Koa. The OpenAPI entry loads no framework.

## Creating a server

### Express

`createExpressServer` creates an Express application with your controllers:

```typescript
import 'reflect-metadata';
import { createExpressServer } from '@kken94/routing-controllers/express';
import { UserController } from './user-controller.js';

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
import { UserController } from './user-controller.js';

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
import { MemberController } from './member-controller.js';
import { UserController } from './user-controller.js';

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

### Koa

`createKoaServer` and `useKoaServer` do the same for Koa:

```typescript
import 'reflect-metadata';
import Koa from 'koa';
import { useKoaServer } from '@kken94/routing-controllers/koa';
import { UserController } from './user-controller.js';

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

### Options

| Option                   | Default | Description                                                                                                                            |
| ------------------------ | ------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `controllers`            | none    | The controller classes, decorated with `@Controller()` or `@JsonController()`, in the order their routes are registered.               |
| `middlewares`            | none    | The global middleware classes, decorated with `@Middleware()`.                                                                         |
| `interceptors`           | none    | The global interceptor classes, decorated with `@Interceptor()`.                                                                       |
| `routePrefix`            | none    | A path in front of every route and global middleware, such as `/api`.                                                                  |
| `validation`             | `true`  | Validates the class parameters; an object gives the options of `@kken94/class-validator`.                                              |
| `responseValidation`     | `false` | Validates the JSON results against their `@ResponseSchema()`: see [Validating responses](#validating-responses).                       |
| `classTransformer`       | `true`  | Builds class instances from requests and turns results into plain objects with `@kken94/class-transformer`.                            |
| `plainToInstanceOptions` | none    | The options of `plainToInstance`, for parameters, such as a [naming policy](#names-in-requests-and-responses).                         |
| `instanceToPlainOptions` | none    | The options of `instanceToPlain`, for results, such as the same policy.                                                                |
| `authorizationChecker`   | none    | Decides whether a request may run an action with `@Authorized()`.                                                                      |
| `currentUserChecker`     | none    | Gives the user of a request, for `@CurrentUser()`.                                                                                     |
| `defaultErrorHandler`    | `true`  | Turns the default error responses on or off.                                                                                           |
| `errorFormatter`         | none    | Shapes the error responses: see [Shaping error responses](#shaping-error-responses).                                                   |
| `authorizationChallenge` | none    | The `WWW-Authenticate` of the 401 responses without one, such as `Bearer realm="api"`.                                                 |
| `onLateError`            | none    | Receives the errors that come after the response started: see [Errors after the response started](#errors-after-the-response-started). |
| `development`            | `false` | Adds the stack, and the name and message of other errors, to error responses. NODE_ENV does not change it.                             |
| `defaults`               | none    | `nullResultCode`, `undefinedResultCode`, and `paramOptions.required`, the default of every parameter.                                  |
| `cors`                   | none    | A CORS middleware: see [CORS](#cors).                                                                                                  |
| `multer`                 | none    | multer on Express, @koa/multer on Koa: see [Uploads](#uploads).                                                                        |
| `bodyParser`             | none    | The options of the body parsers, such as their limits: see [Request bodies](#request-bodies).                                          |

Only the classes you list are registered: an omitted or empty list registers none, and decorating a class does not
register it. Each class of a list needs the decorator of that list. One without it, such as a service or the base class
of some controllers, stops the server at startup, with a `TypeError` that names every such class of the list: its routes
would otherwise be missing without a sign. So does a string, such as a glob pattern of earlier versions: list the
classes themselves, imported from their modules.

### CORS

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

`cors: true` and option objects of earlier versions stop the server at startup with this fix.

### In production

- Keep `development` off, its default: it adds the stacks, and the messages of the errors that are not HTTP errors, to
  the error responses.
- With `useExpressServer`, run with `NODE_ENV=production`, or add an error middleware of your own after it: the errors
  that Express raises before an action starts reach the handler of Express, which otherwise answers with a stack trace
  ([Error middlewares](#error-middlewares)).
- Turn off `X-Powered-By` on an application that you give to `useExpressServer`, as `createExpressServer` does.
- Log the name, the message and the status of errors, and the method and the path of requests: whole errors, URLs and
  headers can carry credentials ([Shaping error responses](#shaping-error-responses)).
- Return redirect targets that you checked ([Headers, redirects and templates](#headers-redirects-and-templates)).

## Controllers

`@JsonController()` declares a controller whose actions answer JSON: results are serialized, request bodies are parsed
as JSON, and only JSON ([Request bodies](#request-bodies)), and errors are answered as JSON. `@Controller()` declares
one whose results are sent as the framework sends them: a string as HTML on Express, an object as JSON. Both take a base
route for their actions.

```typescript
import {
  Body,
  Delete,
  Get,
  JsonController,
  OnUndefined,
  Param,
  Patch,
  Post,
  QueryParam,
} from '@kken94/routing-controllers';

@JsonController('/posts')
export class PostController {
  @Get('/')
  list(@QueryParam('page') page?: number) {
    return posts.list(page ?? 1);
  }

  @Get('/:id')
  getOne(@Param('id') id: number) {
    return posts.find(id);
  }

  @Post('/')
  create(@Body() post: NewPost) {
    return posts.create(post);
  }

  @Patch('/:id')
  update(@Param('id') id: number, @Body() changes: PostChanges) {
    return posts.update(id, changes);
  }

  @Delete('/:id')
  @OnUndefined(204)
  async remove(@Param('id') id: number): Promise<void> {
    await posts.remove(id);
  }
}
```

An action may return a value or a promise of one. A controller is created once and serves every request, unless a
[container](#using-a-service-container) gives its instances.

### Routes

`@Get`, `@Post`, `@Put`, `@Patch`, `@Delete` and `@Head` take a route, `@All` answers every method, and
`@Method('options', '/path')` any other method. Routes follow the syntax of path-to-regexp 8, which Express 5 and
@koa/router share:

| Route          | Matches                                                                         |
| -------------- | ------------------------------------------------------------------------------- |
| `/users/:id`   | `/users/42`, with the parameter `id`                                            |
| `/files/*path` | `/files/a/b.txt`: a wildcard of one or more segments, with the parameter `path` |
| `/users{/:id}` | `/users` and `/users/42`: braces make a part optional                           |

`@Param()` is required by default, so the parameter of an optional part needs `@Param('id', { required: false })`. The
value of a wildcard differs between the drivers: Express gives the list of its segments, `['a', 'b.txt']`, and Koa the
matched path, `'a/b.txt'`. Route parameters are percent-decoded: one that is not valid percent-encoding, such as
`/users/%E0%A4%A`, gets a 400 on both drivers, before any step of the action runs.

Patterns inside a route, such as `/:id(\\d+)`, are not part of this syntax. Use a regular expression route instead:

<!-- not compiled: an action, shown without its controller class -->

```typescript
@Get(/^\/(?<id>\d+)$/)
getOne(@Param('id') id: number) {
  return posts.find(id);
}
```

A regular expression route gives its named groups as parameters by name, and the other groups by position, from
`@Param('0')`. The prefix and the base route of the controller go in front of it as plain text, so that a base route
with parameters, such as `/users/:id`, fits string routes only: in front of a regular expression, it stops the server at
startup. The result matches whole paths, with or without a trailing slash, in place of the `^` at the start of each
alternative of the expression and of the `$` at its end: in `@JsonController('/users')`, `/^\/list$|^\/all$/` answers
`/users/list` and `/users/all`. Without a prefix and a base route, the expression is used as written: one without a `^`,
such as `/\/list$/`, matches the end of any path. Its flags are kept, except `g` and `y`: with them, each match would
start where the match of another request ended, and the route would answer one request and miss the next.

### Route order and the prefix

Routes are registered in the order of the `controllers` list, then in the order of the actions in each class. When two
routes match a request, the first one answers it, and the second never runs: the request goes on to the `after`
middlewares, as any other. Put a controller with `/users/me` before one with `/users/:id`.

`routePrefix` is normalized once: `api/v1`, `/api/v1/` and `/api//v1` all mean `/api/v1`. It applies to every route and
to the global middlewares, on both drivers. It must be a plain path: route parameters, wildcards and patterns stop the
server at startup. The [base route](#base-routes-and-slashes) of the controller comes after it: with
`routePrefix: 'api/'`, `@Get('/list')` in `@JsonController('/users/')` answers `/api/users/list`.

`@RoutePrefix('/admin')` puts a path between the two, on a controller or on a class that controllers
[extend](#inheritance). It has the slashes of a base route: `admin`, `/admin` and `/admin/` are one prefix, `/` adds
nothing, and `api/admin` stops the server at startup, as the base route `api/users` does. It may have parameters, such
as `/tenants/:tenant`, which `@Param('tenant')` reads, in front of string routes only. The global middlewares do not
depend on it: only `routePrefix` limits them.

The global middlewares run for every path under the prefix that the router would match. Both routers ignore letter case
by default, so `/API/users` reaches the routes of `/api` and runs their global middlewares, an authentication guard
included. With a case-sensitive router (the `case sensitive routing` setting of Express, or `sensitive: true` of
@koa/router), the prefix is compared case-sensitively too, in front of a regular expression route with the `i` flag as
well.

No route answers a path glued to the prefix, such as `/apiusers` under `/api`, where the global middlewares do not run:
after the prefix, the path ends or goes on with a slash, whatever the pattern of a regular expression route matches.
Without a base route, such a route must match that slash itself: under `/api`, `@Get(/^\/(?:users|posts)$/)` in
`@JsonController()` answers `/api/users`, and `@Get(/^(?:users|posts)$/)` answers nothing.

### Base routes and slashes

The base route of a controller goes in front of the route of each of its actions, by the same rules on both drivers, in
the metadata of the action and in the paths of [`routingControllersToSpec`](#openapi):

| Base route                      | `@Get('/list')` | `@Get()`  | `@Get(/^\/(\d+)$/)` | `@Get(/^(\d+)$/)` |
| ------------------------------- | --------------- | --------- | ------------------- | ----------------- |
| `/users`, `users`               | `/users/list`   | `/users`  | `/users/42`         | `/users42`        |
| `/users/`, `users/`, `/users//` | `/users/list`   | `/users/` | `/users/42`         | `/users/42`       |
| `/`, `//`                       | `/list`         | `/`       | `/42`               | `/42`             |
| none                            | `/list`         | `/`       | `/42`               | nothing           |

- In front of a route that starts with a slash, the base route loses its trailing slashes, as the prefix does: these
  routes of `@Controller('/')` are those of `@Controller()`. Every string route but the empty one starts with a slash. A
  regular expression does when its pattern does, after an optional `^`, in each of its alternatives. A slash in a group
  or in a character class does not count, nor one that a request may leave out, as in `/^\/?(\d+)$/`.
- In front of any other route, a base route that ends with slashes keeps one.
- A base route without any slash, or with none but those at its end, gets a leading one.
- A route that composes to nothing is the root, `/`. Under a prefix, the root is the prefix itself: `/api` without a
  base route, and `/api/` for the base route `/`.

A base route with parameters follows the same rules: `@Get('/posts')` in `@Controller('/users/:id/')` answers
`/users/7/posts`. It goes in front of string routes only: a regular expression route takes a base route without route
syntax, and stops the server at startup behind any other.

A route that lacks its leading slash stops the server at startup, and `routingControllersToSpec`, with a `TypeError`
that names the controller, the action and the fix:

- a string route: `@Get('list')` would answer `/userslist` behind `/users`. For string routes, an optional part that
  starts with a slash, such as `{/:id}`, counts as a leading slash, in the base route as in the route of the action;
- any route, a string or a regular expression, behind a base route that has a slash but not in front, such as
  `api/users`: no request would reach it, and under the prefix `/api` a string route would be glued to it, as
  `/apiapi/users`;
- without a base route, a regular expression that starts for certain with something else than a slash, in each of its
  alternatives, such as `/^list$/` or `/^\d+$/`. A pattern that starts with a group or a character class, such as
  `/^(\d+)$/`, does not tell, and the server starts. Without a prefix, a pattern without a `^` matches anywhere in the
  path, and needs no slash.

### Strict routers

A default router ignores a trailing slash, and a strict router answers a string route only as it is written. The router
is strict when `useExpressServer` takes an application with the `strict routing` setting, or an
`express.Router({ strict: true })`, and when [`KoaDriver`](#koa) takes a `new Router({ strict: true })` of @koa/router.
The answers are the same on both drivers:

| Action                                            | Default router                         | Strict router             |
| ------------------------------------------------- | -------------------------------------- | ------------------------- |
| `@Get()` in `@Controller('/users')`               | `/users`, `/users/`                    | `/users`                  |
| `@Get()` in `@Controller('/users/')`              | `/users`, `/users/`                    | `/users/`                 |
| `@Get('/')` in either of them                     | `/users`, `/users/`                    | `/users/`                 |
| `@Get('{/:id}')` in `@Controller()`               | `/`, `/42`, `/42/`                     | `/42`                     |
| `@Get('{/:id}')` in `@Controller()`, under `/api` | `/api`, `/api/`, `/api/42`, `/api/42/` | `/api`, `/api/42`         |
| `@Get(/^\/(\d+)$/)` in `@Controller('/users')`    | `/users/42`, `/users/42/`              | `/users/42`, `/users/42/` |

A strict router answers no request to the root for `{/:id}`: the path of such a request is `/`, and the route without
its optional part is empty. A regular expression route is the same on both routers.

### The request and the response

`@Req()` and `@Res()` give the request and the response of the framework, and `@Ctx()` the context on Koa:

```typescript
import type { Request, Response } from 'express';
import { Controller, Get, Req, Res } from '@kken94/routing-controllers';

@Controller('/files')
export class FileController {
  @Get('/report')
  report(@Req() request: Request, @Res() response: Response) {
    return response.attachment('report.csv').send(buildReport(request.query));
  }
}
```

An action that answers by itself, through the response, is left alone once it has answered. On Express, the headers must
be sent when the action returns, or when the promise it returns settles; it may then return anything. On Koa, the action
returns the context or the response, or sets the body and returns nothing.

An Express answer that finishes later, such as `response.sendFile()`, must be awaited. Otherwise the action ends before
anything is sent, and the request gets a 404
([typestack/routing-controllers#611](https://github.com/typestack/routing-controllers/issues/611)):

```typescript
import type { Response } from 'express';
import { Controller, Get, Res } from '@kken94/routing-controllers';

@Controller('/docs')
export class ManualController {
  @Get('/manual')
  async manual(@Res() response: Response) {
    await new Promise<void>((resolve, reject) => {
      response.sendFile('/srv/docs/manual.pdf', error => (error ? reject(error) : resolve()));
    });
    return response;
  }
}
```

## Parameters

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
`transform` (class-transformer options) and `schema` (a validator of [Standard Schema](#standard-schema)). `@Body()` and
`@BodyParam()` also take `options`, those of the body parser of the action ([Request bodies](#request-bodies));
`@RawBody()` takes only these and `required`. A named parameter, such as `@BodyParam('name')` or `@QueryParam('page')`,
reads an own property of its object: a name that the prototype of the object answers, such as `constructor` or
`toString`, has no value, so that a required one is missing rather than given a function.

### Types and conversion

Values from the route, the query string, headers and cookies are strings. Each is converted to the declared type of its
parameter:

| Declared type                | Conversion                                                                                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `string`                     | none                                                                                                                                           |
| `number`                     | a finite decimal number, such as `42`, `-1.5` or `2.5e3`; anything else, such as `''`, `' 1'`, `0x10` or `Infinity`, gets a 400                |
| `bigint`                     | decimal digits with an optional sign, such as `9007199254740993123`; anything else, such as `''`, `0x1f`, `1.0` or `1e3`, gets a 400           |
| `boolean`                    | `'true'` and `'1'` are true, and `''` in the query string, as in `?debug`; `'false'` and `'0'` are false; anything else gets a 400             |
| `Date`                       | a date-time of RFC 3339 with an offset, such as `2026-12-16T10:00:00Z`; anything else, a date alone included, gets a 400                       |
| an array, such as `string[]` | a single value becomes a list of one, repeated values a list; the items stay strings unless the [`type`](#the-type-option) option gives theirs |
| a class                      | an instance built with class-transformer, then [validated](#validation): see below                                                             |

A number and a date are read as class-transformer reads them, strictly: a value that `Number()` or `new Date()` would
read some other way, such as a blank string as 0, `0x10` as 16, or `Dec 25 2026` in the time zone of the server, is
refused rather than guessed. A date-time of RFC 3339 names one instant on every server, and its fields must be a real
date and time: `2026-02-30T10:00:00Z` gets a 400. A date alone, such as `2026-12-16`, names no instant: declare such a
parameter as a `string`.

A `string`, `number`, `bigint`, `boolean` or `Date` parameter takes one value. A list, such as a repeated query
parameter, or an object, such as `{ "$ne": null }` in a JSON body or `?role[$ne]=admin` under the extended query parser
of Express, gets a 400 `ParamNormalizationError`, so that `limit > 100` checks a number and a string parameter holds a
string. Declare the parameter as an array, or give it `isArray: true`, to take a list.

A JSON body gives its values with their JSON types. A `@BodyParam()` of one of these types takes a JSON value of its
declared type, or a string that converts to it as above; a `Date` also takes a number of milliseconds, and a `bigint` an
integer up to `Number.MAX_SAFE_INTEGER`, past which a number of JSON loses digits. Any other value gets the same 400:
`{ "name": 123 }` for a `string`, `1` for a `boolean`, or `true` for a `number`, so that a string parameter never
receives a number, which code such as `Buffer.from()` or a password hash would reject with a 500. The items of a typed
list, such as `@BodyParam('ids', { type: Number, isArray: true })`, are checked the same way, `null` included.

A `bigint`, such as the id of a `bigint` column of a database, travels as the text of its digits, since JSON has none.
In a class, `@Type(() => BigInt)` reads it from a body, and `@IsBigInt()` refuses what is none; a [result](#responses)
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
under a [naming policy](#names-in-requests-and-responses). A string that fills no property stays as it is.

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
  `keyof T`: declare it with a concrete type, such as `string`, to receive the string. With an
  [`@AnyOf()`](https://github.com/kKen94/class-validator/blob/main/docs/nested-objects.md#one-of-several-rules), such as
  that of a `string | string[]`, a property recorded as `Object` receives the string as it came, or the list of a
  repeated key.

### The type option

TypeScript records the type of a parameter as written, which is not always the type you mean. The `type` option says
which:

<!-- not compiled: actions, shown without their controller class -->

```typescript
@Post('/batch')
createMany(@Body({ type: NewPost }) items: NewPost[]) {
  return items.map(item => posts.create(item));
}

@Get('/by-tags')
byTags(@QueryParam('tag', { type: String, isArray: true }) tags: string[]) {
  return posts.withTags(tags);
}
```

A parameter declared as an array whose `type` is a class is an array of that class: each item is built and validated.
With a type such as `String`, `Number` or `BigInt`, `isArray: true` says that the parameter is a list of it: a single
value, such as `?ids=1` or `{ "ids": 1 }` in a JSON body, becomes a list of one, and each item is converted, so
`?ids=1&ids=2` gives `[1, 2]` to `@QueryParam('ids', { type: Number, isArray: true }) ids: number[]`.

The startup check tells you when a type is needed. TypeScript records `Object` for an interface, `any`, `unknown`, and a
union with `undefined` or `null` under `strict`: write `page?: number` rather than `page: number | undefined`. A class
imported with `import type` is recorded as `Function`: import it as a value.

### Required parameters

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
[custom decorators](#custom-parameter-decorators) included. Without `required`, a missing body is `{}`: the validation
of its class runs on it, and the action receives it.

### Query strings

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
`page=2`. `@Expose({ name: 'page[size]' })` names that very key. The [OpenAPI document](#openapi) has one parameter for
the parts of a key, here `page`, an object with the style `deepObject`.

### Request bodies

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

### The raw body

`@RawBody()` gives the bytes of the request body in a `Buffer`, for what parsing would lose: a signature, which covers
the bytes that the client sent, or a format that no parser reads, such as Protocol Buffers.

```typescript
import { createHmac, timingSafeEqual } from 'node:crypto';
import { IsInt, IsString } from '@kken94/class-validator';
import {
  Body,
  HeaderParam,
  JsonController,
  OnUndefined,
  Post,
  RawBody,
  UnauthorizedError,
} from '@kken94/routing-controllers';

class OrderEvent {
  @IsString()
  type: string;

  @IsInt()
  orderId: number;
}

@JsonController('/webhooks')
export class WebhookController {
  @Post('/orders')
  @OnUndefined(204)
  receive(
    @RawBody() raw: Buffer,
    @HeaderParam('x-signature', { required: true }) signature: string,
    @Body({ required: true }) event: OrderEvent,
  ): void {
    const expected = createHmac('sha256', webhookSecret).update(raw).digest();
    const received = Buffer.from(signature, 'hex');
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw new UnauthorizedError();
    logger.info(`Order ${event.orderId}: ${event.type}`);
  }
}
```

The bytes are those that the client sent, once decompressed. A request without a body gives an empty `Buffer`, or a 400
with `required: true`. The value is neither converted nor validated: declare the parameter as a `Buffer` or a
`Uint8Array`, and read a text from the `Buffer` with `raw.toString('utf8')`.

Next to `@Body()`, `@BodyParam()` or a [custom decorator](#custom-parameter-decorators) that reads the body, the body is
parsed, refused and validated as it is without `@RawBody()`; an action that is not JSON also answers a 415 to a body
that its parser does not take, rather than giving no bytes. Alone, `@RawBody()` parses nothing: it takes any media type,
a missing one included, and `request.body` holds the same bytes. Its limit is then the one of JSON bodies, on every
action: 100kb on Express and 1mb on Koa, unless the `bodyParser` option of the server or the `options` of the decorator
give another, such as `@RawBody({ options: { limit: '5mb' } })` on Express and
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

### Uploads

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

### Sessions and state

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
value that is already an instance of the class of the parameter, such as a user that a cache shares between requests, is
then validated as it is: it is never built anew, and never whitelisted, so that the validation cannot delete its
properties. The errors of their 400s leave out the values, which belong to the server. A validated `@Session()` class
needs `validate: { forbidNonWhitelisted: false }` under a server that forbids what the classes do not declare: the
session has fields of its own, such as `cookie`, which the whitelist then strips from the instance that the action
receives ([What validation never skips](#what-validation-never-skips)).

## Responses

What an action returns becomes the body of the response: objects as JSON, class instances first turned into plain
objects with [class-transformer](#transforming-parameters-and-results). A `@JsonController()` sends a string as a JSON
string; a `@Controller()` sends it as text. A `bigint` goes out as the text of its decimal digits, wherever it is in the
result, and one that an action returns is sent as that string.

### Status codes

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

### Headers, redirects and templates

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

The headers of an action apply to its successful responses only, never to its errors. `@ContentType()`, or
`@Header('Content-Type', ...)`, which means the same, also decides how the result goes out: as JSON when it is a JSON
type, such as `application/vnd.api+json`, and as it is otherwise, so that a string of CSV has no quotes.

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

### Streams, async iterables and binary data

A Node.js stream, a web `ReadableStream`, or a readable stream of another library with the methods and fields of a
Node.js `Readable`, such as those of readable-stream, is piped to the response, and a `Buffer` or another typed array is
sent as bytes, without class-transformer. Another object with a `pipe()` method, such as an RxJS Observable, is no
stream: it goes out as JSON, and [Server-sent events](#server-sent-events) shows how to send its values. Set their type
with `@ContentType()`: without it, both drivers send them as `application/octet-stream`, so that a browser never takes
the bytes, such as those of a file a user uploaded, for a page of your site. On Express, a stream that fails, or closes
before its end, is answered as an error of the action before its first byte; after it, the response is cut, and the
error goes to [`onLateError`](#errors-after-the-response-started). The stream is destroyed when the client leaves. On
Koa, Koa pipes the stream itself, closes the connection when the stream fails, and emits `error` on the application.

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
middleware set, or else JSON for a [JSON action](#request-bodies) and bytes for another:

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
[`onLateError`](#errors-after-the-response-started), and Koa emits `error` on the application.

Each value is read once the response takes it, so a slow client holds the others back. When the client leaves, the
iterable is closed: a generator runs its `finally`, to release a cursor for example, once what it waits for settles, and
a stream is destroyed. The same happens when an interceptor fails after the action returned them. A `HEAD` request, and
an action whose status has no body, such as a 204, read the first value, then close the iterable.

### Server-sent events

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
through [class-transformer](#transforming-parameters-and-results) as any result. Any other value is an error, such as
`{ temperature: 5 }`, which the client would drop in silence: put it in `data`.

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

## Middlewares

### Global middlewares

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

A middleware that throws, or returns a rejected promise, passes its error on once, to the [error handling](#errors), on
both drivers: an `UnauthorizedError` of an authentication middleware is answered as a 401. On Express, an `HttpError`
passed to `next` goes the same way; other errors passed to `next` go on to the error middlewares as they are.

### Middlewares of controllers and actions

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

### The order of a request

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

| Order | Interceptor                                                                                                       | Priority |
| ----- | ----------------------------------------------------------------------------------------------------------------- | -------- |
| 1     | `@UseInterceptor(FlushInterceptor, { priority: 10 })` on the controller, or on the action                         | 10       |
| 2     | a global one, whose class has `@Interceptor()`                                                                    | 0        |
| 3     | `@UseInterceptor(FilterInterceptor)` on the controller                                                            | 0        |
| 4     | `@UseInterceptor(FilterInterceptor)` on the action                                                                | 0        |
| 5     | a global one, whose class has `@Interceptor({ priority: -100 })`, such as an [envelope](#shaping-error-responses) | -100     |

## Errors

### HTTP errors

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

| Class                                 | Extends               | Status | Thrown when                                                               |
| ------------------------------------- | --------------------- | ------ | ------------------------------------------------------------------------- |
| `ParamRequiredError`                  | `BadRequestError`     | 400    | A required parameter is missing.                                          |
| `ParamNormalizationError`             | `BadRequestError`     | 400    | A value cannot be converted to the type of its parameter.                 |
| `ParameterParseJsonError`             | `BadRequestError`     | 400    | A value read as JSON is not JSON.                                         |
| `ParamValidationError`                | `BadRequestError`     | 400    | A value fails its validation.                                             |
| `ParamSchemaError`                    | `BadRequestError`     | 400    | A value fails the Standard Schema validator of its `schema` option.       |
| `ParamDepthExceededError`             | `BadRequestError`     | 400    | A value is nested more than `maxDepth` levels deep.                       |
| `AuthorizationRequiredError`          | `UnauthorizedError`   | 401    | The checker denies an action without roles, or a required user is absent. |
| `AccessDeniedError`                   | `ForbiddenError`      | 403    | The checker denies an action with roles.                                  |
| `AuthorizationCheckerNotDefinedError` | `InternalServerError` | 500    | `@Authorized()` without `authorizationChecker`, at startup.               |
| `CurrentUserCheckerNotDefinedError`   | `InternalServerError` | 500    | `@CurrentUser()` without `currentUserChecker`, on a request.              |
| `ResponseValidationError`             | `Error`               | 500    | A result that its `@ResponseSchema()` refuses, with `responseValidation`. |
| `ParamConfigurationError`             | `TypeError`           | none   | Parameters that cannot be handled, at startup.                            |

The errors at startup stop the server before it answers any request ([Startup errors](#startup-errors)). The startup
checks report a `@CurrentUser()` without `currentUserChecker` in a `ParamConfigurationError`, so that a request meets
`CurrentUserCheckerNotDefinedError` only when the checker was removed from the driver afterwards. A
`ResponseValidationError` is a fault of the server, which the client gets as the generic 500
([Validating responses](#validating-responses)).

### Error responses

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
`errors` and `paramName` in the 400 of a parameter that is not valid ([Validation errors](#validation-errors)), and
`stack` in [development mode](#development-mode). There is no `instance`: an [errorFormatter](#shaping-error-responses)
can add one.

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

The errors of a [JSON action](#request-bodies) are problem details whatever its successful response is, such as a file
with `@ContentType('text/csv')`. The other actions, those of a `@Controller()` without a JSON `@ContentType()`, answer
errors as text: the message of an `HttpError`, else its name; the message of a client error when it is exposed, else the
reason phrase of its status, else its name; or `Internal Server Error`. Every error response is sent with
`X-Content-Type-Options: nosniff` and `Cache-Control: no-store`, and without the headers that the action sets for its
successes.

The headers of an error go out with it: those of the `headers` option of an `HttpError`, and the `Allow`, `Retry-After`
and `WWW-Authenticate` of a client error whose message is exposed, such as the one of
`context.throw(405, { headers: { Allow: 'GET' } })` on Koa, but none of its other headers. A 401 without a
`WWW-Authenticate` gets the challenge of the `authorizationChallenge` option, such as `'Bearer realm="api"'`, as RFC
9110 asks of every 401: those of `@Authorized()`, of the `currentUserChecker` and of an `UnauthorizedError` alike.

Messages never quote the request: no URL, query string or value. For example `Query parameter "page" is required.`,
`Given parameter page is invalid: its value cannot be parsed into number.`, `Authorization is required.` and
`Access is denied.`.

### Errors that no action answers

Some errors come before any action, or without one: those of the global middlewares that run before the routes, the 400
of a route parameter that is not valid percent-encoding, and the requests that no route answers. On a server whose
actions are all JSON, as `@JsonController()` declares them, they are problem details too, and on a server whose actions
are all text, text. On a server with both, they follow the `Accept` header of the request, with `Vary: Accept`: text
when it prefers `text/plain`, and problem details otherwise, as RFC 9457 allows.

`createKoaServer` answers the requests that Koa would answer with a 404 in text: a path that no route matches gets a
404, a method that the route of the path does not take a 405, with the methods it takes in `Allow`, and a method that
the router does not know, such as `PROPFIND`, a 501. An action that answers a 404 itself, as `@OnUndefined(404)` does,
keeps its answer. `useKoaServer` leaves these requests to the application, which may answer them itself; to have them
answered there too, create the driver, which takes the `cors`, `multer` and `bodyParser` options itself ([Koa](#koa)):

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

### Development mode

With `development: true`, JSON error responses also carry the `stack`, text ones are the stack, and errors that are not
an `HttpError` show their name and message, as `name` and `detail`, never their other fields; an `HttpError` with a code
that is not the status of an error shows them with its 500. It is off unless set: NODE_ENV does not change it. Never
turn it on for a server that clients outside development reach.

### Shaping error responses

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

The successes have no formatter of their own: a global [interceptor](#interceptors) with the lowest priority receives
each result last, with its action, and shapes it:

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

### Errors after the response started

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

### Error middlewares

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

### Startup errors

A server whose configuration cannot work stops when it starts, before it registers any route. The error names what is
wrong and the fix:

- a `ParamConfigurationError` lists every parameter that cannot be handled: an unknown type, a class-typed `@Param()`, a
  validated class without rules or with a `@ValidateNested()` property without a class, a class that class-transformer
  refuses for every value ([What validation never skips](#what-validation-never-skips)), a validated class with
  `classTransformer: false`, a `@HeaderParams()`, `@CookieParams()` or validated `@Session()` class with `whitelist` and
  `forbidNonWhitelisted`, a `@RawBody()` that is no `Buffer` or `Uint8Array`, or on an action with uploads,
  `@CurrentUser()` without `currentUserChecker`, uploads without `multer`, `@State()` on Express, and a `schema` option
  that is no Standard Schema validator or comes with `type`, `isArray`, `transform` or `validate`;
- an `AuthorizationCheckerNotDefinedError` when an action has `@Authorized()` and there is no `authorizationChecker`;
- a `TypeError` for a list that holds anything but classes with the decorator of that list ([Options](#options)), a
  `routePrefix` with route syntax, the route of an action without its leading slash, such as `@Get('list')`, a string or
  regular expression route that does not start with `/` once the base route of its controller is in front of it, or a
  regular expression route behind a base route with route syntax ([Base routes and slashes](#base-routes-and-slashes)),
  a middleware class without a `use()` or `error()` method, or without `use()` on Koa, an interceptor class without
  `intercept()`, a `cors` or `multer` option that is not a function, a `bodyParser` option that does not hold the
  options of the parsers of the driver, any of the three that `createExecutor` gets and the driver does not, a router
  with a prefix of its own in [`KoaDriver`](#koa), an `errorFormatter` or `onLateError` that is not a function, an
  `authorizationChallenge` that is not the value of a header, a `responseValidation` with `whitelist` and without
  `forbidNonWhitelisted`, and the options of earlier versions `classToPlainTransformOptions`,
  `plainToClassTransformOptions` and `errorOverridingMap`;
- a `TypeError` that lists the actions whose responses `responseValidation` would all refuse, or not check: a class of
  their `@ResponseSchema()` without validation rules, while `forbidUnknownValues` is on, its default, with a
  `@ValidateNested()` property without a class, or that class-transformer refuses for every value. Without the option,
  the classes of the responses are not checked, and an instance that class-transformer cannot write is a 500.

The decorators check their own arguments when they are applied: a status code out of range, or a decorator in the wrong
place, throws a `TypeError` while the class is defined.

## Validation

Validation is on by default. A class-typed parameter is built with class-transformer and validated with class-validator
before the action runs, so the action receives a valid instance:

```typescript
import { Type } from '@kken94/class-transformer';
import { IsEmail, IsString, Length, ValidateNested } from '@kken94/class-validator';

class Address {
  @IsString()
  street!: string;

  @IsString()
  city!: string;
}

export class NewCustomer {
  @Length(1, 100)
  name!: string;

  @IsEmail()
  email!: string;

  @ValidateNested()
  @Type(() => Address)
  address!: Address;
}
```

The classes that `PartialType`, `PickType`, `OmitType` and `IntersectionType` of
[`@kken94/class-validator/mapped-types`](https://github.com/kKen94/class-validator/blob/main/docs/mapped-types.md) make
work as parameter types too, with the rules, the class-transformer decorators and the declared types of the properties
they take:

```typescript
import { OmitType, PartialType } from '@kken94/class-validator/mapped-types';

export class CustomerUpdate extends PartialType(NewCustomer) {}
export class CustomerSummary extends OmitType(NewCustomer, ['address']) {}
```

The rules can read the request, such as its user or its language, as the `context` of their arguments: see
[Reading the request in a transform or a rule](#reading-the-request-in-a-transform-or-a-rule).

The `validation` option gives the options of class-validator for every parameter, and the `validate` option of a
parameter is merged over them:

```typescript
import { createExpressServer } from '@kken94/routing-controllers/express';

const app = createExpressServer({
  controllers: [CustomerController],
  validation: { whitelist: true, forbidNonWhitelisted: true },
});
```

`whitelist` strips the properties that have no rule, and `forbidNonWhitelisted` rejects them. One name goes through:
that of a property which the request writes under [another name](#names-in-requests-and-responses), such as `maxItems`
for `max_items`. class-transformer drops it before the validation, so that the property keeps its default: a client that
sends it gets no error. `validate: false` on a parameter, or `validation: false` on the server, turns validation off;
`validate: true`, or options, on a parameter turn it on for that parameter even then. The whitelist strips the instance
that class-transformer builds from the request, never an object of your application: a value that already is an instance
of the class of the parameter, such as a user in the session or the state, is validated without `whitelist` and
`forbidNonWhitelisted`, and left as it is.

### One of several classes

A parameter that takes one of several classes is declared with the class that they extend, abstract or not, whose
`@Discriminator()` of
[class-transformer](https://github.com/kKen94/class-transformer/blob/main/docs/nested-objects.md#a-discriminator-on-the-class)
tells them apart:

```typescript
import { Discriminator } from '@kken94/class-transformer';
import { IsPositive } from '@kken94/class-validator';
import { Body, JsonController, Post } from '@kken94/routing-controllers';

@Discriminator({
  property: 'kind',
  subTypes: () => [
    { name: 'circle', value: Circle },
    { name: 'square', value: Square },
  ],
})
export abstract class Shape {}

export class Circle extends Shape {
  @IsPositive()
  radius!: number;
}

export class Square extends Shape {
  @IsPositive()
  side!: number;
}

@JsonController('/shapes')
export class ShapeController {
  @Post('/')
  add(@Body() shape: Shape) {
    return shape instanceof Circle ? Math.PI * shape.radius ** 2 : (shape as Square).side ** 2;
  }
}
```

The body `{ "kind": "circle", "radius": 2 }` gives a `Circle`, with the rules of `Circle`. One whose `kind` is missing,
or names neither class, gets a 400 that lists the names, `kind must be one of the following values: circle, square`. It
is the only error of a body, since class-transformer stops there, however deep the object is; in a list body, every
other item still reports its own. `Shape` itself needs no rules. The [document](#openapi) describes the body with
`oneOf` and `discriminator`. A body that no property tells apart goes through a [`schema`](#standard-schema).

To accept the other names, give the discriminator a `fallback`: a function that returns the class of such objects, which
needs a rule. No class receives the name, unless `keepDiscriminatorProperty` is `true`:

```typescript
import { Discriminator } from '@kken94/class-transformer';
import { IsPositive, IsString } from '@kken94/class-validator';

@Discriminator({
  property: 'kind',
  subTypes: () => [{ name: 'disc', value: Disc }],
  fallback: () => OtherFigure,
  keepDiscriminatorProperty: true,
})
export abstract class Figure {
  @IsString()
  kind!: string;
}

export class Disc extends Figure {
  @IsPositive()
  radius!: number;
}

export class OtherFigure extends Figure {}
```

The body `{ "kind": "hexagon" }` gives an `OtherFigure` whose `kind` is `hexagon`. Without the option, a class that
declares `kind` with a rule would refuse every object, since the instance has none.

### Validation errors

A value that fails validation gets a 400 `ParamValidationError`, a `BadRequestError`, whose body carries the errors of
class-validator, with the names and the values that the client sent. For example, this class

```typescript
import { Expose, Type } from '@kken94/class-transformer';
import { IsInt, IsString, ValidateNested } from '@kken94/class-validator';

export class OrderLine {
  @Expose({ name: 'product_id' })
  @IsInt()
  productId!: number;
}

export class NewOrder {
  @Expose({ path: ['customer', 'name'] })
  @IsString()
  customerName!: string;

  @ValidateNested({ each: true })
  @Type(() => OrderLine)
  lines!: OrderLine[];
}
```

answers the body `{ "customer": { "name": 5 }, "lines": [{ "product_id": "a" }] }` with:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "Request body is invalid: customer.name (isString), lines[0].product_id (isInt)",
  "name": "ParamValidationError",
  "errors": [
    {
      "property": "customer",
      "children": [
        {
          "property": "name",
          "value": 5,
          "children": [],
          "constraints": { "isString": "customer.name must be a string" }
        }
      ]
    },
    {
      "property": "lines",
      "value": [{ "product_id": "a" }],
      "children": [
        {
          "property": "0",
          "value": { "product_id": "a" },
          "children": [
            {
              "property": "product_id",
              "value": "a",
              "children": [],
              "constraints": { "isInt": "product_id must be an integer number" }
            }
          ]
        }
      ]
    }
  ]
}
```

- `detail` lists at most ten failed properties, with their rules.
- `errors` holds the `ValidationError` objects, one level for each key and for each position of a list; those of a list
  body start with the positions. The `value` is what the client sent there, before the conversion of class-transformer,
  or the value of the class where the client sent none; in a query and the like, the converted one. A `bigint` is the
  text of its digits, while the error that an `errorFormatter` receives keeps the `bigint`. When one is nested too deep
  to be written as JSON, the errors go out without their values. `validation: { validationError: { value: false } }`
  leaves the values out, and `{ target: true }` adds the validated objects as `target`.
- The errors of the headers, the cookies, the session and the state leave out the values, and the targets that hold
  them, whatever the options of the server: they hold credentials, such as an `Authorization` header or a session
  cookie, and the data of the server. Only the `validate` option of the parameter itself gives them back, with
  `validationError: { value: true }` or `{ target: true }`.
- `paramName` names the parameter, when it has a name.

`validation: { propertyPath: property => [property] }` gives the names of the classes instead, `customerName` here. An
instance that is validated as it is, such as a user in the session, has no other names.

At most 1,000 values are reported, for a list body as for any other, so that a large body does not get a far larger
answer: the `maxErrors` of `validation` changes the limit. A validator that throws, such as a custom rule with a bug,
gives a 500, not a 400.

A value nested more deeply than class-transformer builds or class-validator validates, 64 levels unless their `maxDepth`
option, in `plainToInstanceOptions`, `validation` or the options of the parameter, says otherwise, gets a 400
`ParamDepthExceededError`, whose `detail` names the limit: such a value is made to exhaust the stack of the server, and
is no data that an action expects. A result of an action that is nested that deep, such as one that refers to itself, is
a fault of the server: a 500.

### What validation never skips

routing-controllers 0.x turned class-validator's `forbidUnknownValues` off, which let invalid values through
([typestack/routing-controllers#518](https://github.com/typestack/routing-controllers/issues/518)). It now stays `true`,
its default, so a value that is not an instance of the class is rejected. A value that can never be one, such as a
number or an array where an object is expected, is rejected even with `forbidUnknownValues: false`, and the error says
so: `the value must be an object, not an array`. What would make validation pass anything is a startup error instead,
which names the class and the property that leads to it:

- a validated class without rules, which `forbidUnknownValues` would reject on every request;
- a `@ValidateNested()` property whose class class-transformer cannot know: add `@Type(() => Address)`;
- a validated class parameter with `classTransformer: false`, which would never be built;
- a class that class-transformer refuses for every value, validated or not: a discriminator without classes, or that
  does not name the subclass which the parameter takes, and two properties to which the naming policy gives one name.

The checks go through the nested classes, those of an `@AnyOf()` included. In place of a class with a discriminator they
look at the classes that it names and at its fallback. The function of a `@Type()` that reads the value to choose the
class names none before a request, and is trusted.

**A property that the request cannot fill is not validated.** With `@Exclude({ toClassOnly: true })`, or an `@Expose()`
for a group that the parameter does not have, class-transformer never takes the property from the request, so that its
value, if any, is the one that the class gives. A rule about it would refuse every request, for something that no client
can send. One class can therefore serve a request and its response:

```typescript
import { Exclude } from '@kken94/class-transformer';
import { IsInt, IsString } from '@kken94/class-validator';

export class Article {
  // Of the server alone: not read from a request, and required in a response.
  @Exclude({ toClassOnly: true })
  @IsInt()
  id!: number;

  @IsString()
  title!: string;
}
```

`validation: { properties: () => true }` runs the rules of every property, those included. A rule about the whole
object, of [`@ValidateObject()`](https://github.com/kKen94/class-validator/blob/main/docs/conditions.md#object-rules),
does not run when one of the `properties` that it lists is not validated; one that lists none always runs, and reads
`undefined` for what the request could not fill: list them.

Arrays of classes are validated item by item, and actions with `transformRequest: false` still validate their
parameters: they receive the plain value. That value is the request's own, which `whitelist` cannot strip, so
`whitelist` without `forbidNonWhitelisted` on such an action is a startup error too: the properties without rules would
reach it.

The other way round, `forbidNonWhitelisted` on a class of `@HeaderParams()`, `@CookieParams()` or a validated
`@Session()` is a startup error: every request has headers that the class does not declare, such as `Host` and
`User-Agent`, the browser sends the cookies of the other applications of the domain, and the session middleware gives
every session fields of its own, such as `cookie` with express-session and `isNew` with koa-session, so that each
request would get a 400. Set `validate: { forbidNonWhitelisted: false }` on such a parameter: the whitelist then strips
them.

### Standard Schema

A parameter can be validated by any [Standard Schema](https://standardschema.dev) validator, such as those of zod,
valibot or ArkType, instead of a class:

```typescript
import { Body, JsonController, Post } from '@kken94/routing-controllers';
import { z } from 'zod';

const NewUser = z.object({ email: z.email(), age: z.coerce.number().int().min(18) });

@JsonController('/users')
export class UserController {
  @Post()
  create(@Body({ schema: NewUser }) user: z.infer<typeof NewUser>) {
    return user;
  }
}
```

The schema receives the value as the request has it: strings for route parameters, query parameters, headers and cookies
(`parse: true` parses JSON first), the parsed body for `@Body()`, the values of the session and the state as they are.
Its output is what the action receives. It takes the place of the conversions of this library, of class-transformer and
of class-validator for that parameter, so `type`, `isArray`, `transform` and `validate` cannot be given with it: the
server does not start. It runs on a missing value too, so that its defaults apply; `required: true` still answers a
missing value with a 400 first.

A rejected value is a 400 `ParamSchemaError`, whose `detail` lists the paths of the issues, at most ten, and whose
`errors` lists the issues, each with its `path` and its `message`:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "Request body is invalid: age",
  "name": "ParamSchemaError",
  "errors": [{ "path": ["age"], "message": "Too small: expected number to be >=18" }]
}
```

The `errors` stop after 1,000 issues, and before the JSON of their paths and messages passes 100,000 characters; the
first issue is always there, and no text is cut. Each path repeats the keys above it, so that one long key over many
wrong items would otherwise make an answer a thousand times larger than the request. The `detail` counts every issue,
and the `issues` of the error hold them all, for the logs.

For the headers, the cookies, the session and the state the messages are `'is invalid'`, since the message of a library
may quote the value; the `issues` of the error keep them. A validator that throws gives a 500. The OpenAPI document
describes the parameter with the JSON Schema of the validator when its library provides one, as zod does through
Standard JSON Schema, and leaves it open otherwise.

### Validating responses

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
  // Also refuses the properties that the classes do not declare, such as a password that an entity carries.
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
errors, binary data, streams of bytes, redirects and templates are not validated.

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
classes do not declare. So is a class that would refuse every result, or not check a property of it: one without
validation rules, while `forbidUnknownValues`, the default, rejects such values, or one with a `@ValidateNested()`
property whose class class-transformer cannot know. The error lists the actions, as for
[parameters](#what-validation-never-skips). To send only what a class declares, use `@Exclude()` and `@Expose()` of
[class-transformer](#transforming-parameters-and-results).

The option is off by default, since each result is then converted and validated once more: turn it on where the cost is
acceptable, such as in development and in the tests.

## Transforming parameters and results

class-transformer builds the class instances of the parameters with `plainToInstance`, and turns results into plain
objects with `instanceToPlain`. Its options apply at every level:

| Where                | Parameters                         | Results                                      |
| -------------------- | ---------------------------------- | -------------------------------------------- |
| server               | `plainToInstanceOptions`           | `instanceToPlainOptions`                     |
| controller or action | `{ transformRequest: false }`      | `{ transformResponse: false }`               |
| action               |                                    | `@ResponseClassTransformOptions({ groups })` |
| parameter            | `@Body({ transform: { groups } })` |                                              |

```typescript
import { Exclude, Expose } from '@kken94/class-transformer';
import { Get, JsonController, Param, ResponseClassTransformOptions } from '@kken94/routing-controllers';

export class Account {
  id!: number;
  email!: string;

  @Exclude()
  passwordHash!: string;

  @Expose({ groups: ['admin'] })
  lastLogin!: Date;
}

@JsonController('/accounts')
export class AccountController {
  @Get('/:id')
  @ResponseClassTransformOptions({ groups: ['admin'] })
  getOne(@Param('id') id: number) {
    return accounts.find(id);
  }
}
```

`classTransformer: false` turns class-transformer off: parameters are then plain values, and validated class parameters
stop the server at startup. Each value of an async iterable is transformed on its own, as a result is, and so is the
`data` of a server-sent event. Streams of bytes and typed arrays are never transformed.

It is class-transformer that writes the text of a `bigint`: with `classTransformer: false`, or
`transformResponse: false`, a result that holds one is a 500, since `JSON.stringify()` throws for it. So is a result
that refers to itself. On Koa, which writes the JSON once the action is over, these 500s are those of Koa itself, in
text, which no `errorFormatter` sees. The parameters are still read.

### Names in requests and responses

`@Expose({ name })` and `@Expose({ path })` give a property another name in JSON, or a place inside an object, and the
`namingPolicy` of class-transformer gives one to every property:

```typescript
import { snakeCaseNaming } from '@kken94/class-transformer';
import { createExpressServer } from '@kken94/routing-controllers/express';

const app = createExpressServer({
  controllers: [CustomerController],
  // The property firstName of a class is first_name in the requests, and in the responses.
  plainToInstanceOptions: { namingPolicy: snakeCaseNaming },
  instanceToPlainOptions: { namingPolicy: snakeCaseNaming },
});
```

These are the names of the bodies and of the results, and also of the query, the headers, the cookies and the route
parameters that a class takes, of the [errors](#validation-errors) and of the [OpenAPI document](#openapi). A name for
one direction, as in `@Expose({ name: 'id', toPlainOnly: true })`, holds in the requests or in the responses alone. Only
the properties of classes are named: the keys of a `Map`, of a record or of an object without a class are data, and stay
as they are.

### Reading the request in a transform or a rule

The functions of `@Transform()`, `@Type()` and `@Exclude({ if })`, and the rules of class-validator with their messages
and their conditions, receive the [action of the request](#the-action-of-a-request) as their `context`: the same object
that the interceptors and the checkers receive.

```typescript
import type { Request } from 'express';
import { Transform } from '@kken94/class-transformer';
import {
  IsInt,
  Validate,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from '@kken94/class-validator';
import type { Action } from '@kken94/routing-controllers';

@ValidatorConstraint({ name: 'isOwnTenant' })
class IsOwnTenant implements ValidatorConstraintInterface {
  validate(tenant: unknown, { context }: ValidationArguments<object, Action<Request> | undefined>): boolean {
    return tenant === context?.request.get('x-tenant');
  }
}

export class Product {
  @IsInt()
  id!: number;

  @Validate(IsOwnTenant)
  tenant!: string;

  // { en: 'Desk', it: 'Scrivania' } in the database, and the name in the language of the client in the response.
  @Transform<Record<string, string>, Product, Action<Request> | undefined>(
    ({ value, context }) => value[context?.request.acceptsLanguages('en', 'it') || 'en'],
    { toPlainOnly: true },
  )
  name!: Record<string, string>;
}
```

On Koa, `context.context` is the context of Koa, with its state and its session: type it as
`Action<Request, Response, Context> | undefined`, with the types of Koa. The `| undefined` is for the same class outside
a request, in a job or a test, where there is no action: TypeScript takes the type as you state it, and cannot ask for
it.

The context reaches every parameter with a class, each result, each value of an async iterable and the `data` of each
event, and the [validation of the responses](#validating-responses). A `context` of your own, in any of the options of
class-transformer and class-validator above, takes its place, and `context: undefined` gives none. It is never in an
error, nor in a response. A [Standard Schema](#standard-schema) receives none, since its interface has no place for it.

### Values of other libraries

A result that holds an `ObjectId`, a decimal or a date of another library goes out as `JSON.stringify()` writes it, with
the `toJSON()` of its class, and needs no decorator. A body gives such a value as text: a `@Transform()` that makes it
only from text that is right, with `@IsInstance()`, answers anything else with a 400:

```typescript
import { Transform } from '@kken94/class-transformer';
import { IsInstance } from '@kken94/class-validator';
import { JSONSchema } from '@kken94/class-validator/json-schema';
import { ObjectId } from 'bson';

export class PostUpdate {
  // The document cannot know the JSON of an ObjectId.
  @JSONSchema(() => ({ type: 'string', pattern: '^[0-9a-f]{24}$' }))
  @IsInstance(ObjectId)
  @Transform(({ value }) => (typeof value === 'string' && ObjectId.isValid(value) ? new ObjectId(value) : value), {
    toClassOnly: true,
  })
  author!: ObjectId;
}
```

`@Type(() => ObjectId)` is not for a body: of an object such as `{}` it would make a new, random id, which the
validation accepts. class-transformer says more on the
[values of other libraries](https://github.com/kKen94/class-transformer/blob/main/docs/values.md#values-of-other-libraries).

## Authorization

`@Authorized()` restricts a controller or an action to the requests that the `authorizationChecker` allows:

```typescript
import type { Request } from 'express';
import { Authorized, Get, JsonController } from '@kken94/routing-controllers';
import { createExpressServer } from '@kken94/routing-controllers/express';

@JsonController('/admin')
@Authorized('admin')
class AdminController {
  @Get('/audit')
  @Authorized(['auditor'])
  audit() {
    return audits.list();
  }
}

const app = createExpressServer({
  controllers: [AdminController],
  authorizationChecker: async (action, roles) => {
    const user = await userFromToken((action.request as Request).headers.authorization);
    return user !== undefined && roles.every(role => user.roles.includes(role));
  },
});
```

The checker receives the action and the roles: those of the controller first, then those of the action, here
`['admin', 'auditor']`. The request of the action is `unknown`, since the library serves either framework: the checker
casts it to the type of its framework, as `action.request as Request` does above
([The action of a request](#the-action-of-a-request)). Only `true`, or a promise of `true`, lets the request go on: any
other value denies it, such as the user that a checker found and returned by mistake, the string `'false'` or `1`, so
that a checker that returns the wrong thing closes the routes rather than opens them. When it denies a request, an
action without roles answers a 401 (`AuthorizationRequiredError`), with the `WWW-Authenticate` of the
`authorizationChallenge` option, and one with roles a 403 (`AccessDeniedError`). It runs after the body parser and
before the uploads and the `@UseBefore()` middlewares: see [the order of a request](#the-order-of-a-request).

### The current user

`@CurrentUser()` gives the user that the `currentUserChecker` returns for the request:

```typescript
import type { Request } from 'express';
import { CurrentUser, Get, JsonController } from '@kken94/routing-controllers';
import { createExpressServer } from '@kken94/routing-controllers/express';

@JsonController('/me')
class ProfileController {
  @Get('/')
  me(@CurrentUser({ required: true }) user: User) {
    return user;
  }
}

const app = createExpressServer({
  controllers: [ProfileController],
  currentUserChecker: action => userFromToken((action.request as Request).headers.authorization),
});
```

With `required: true`, a request without a user gets a 401. The `currentUserChecker` runs before the other parameters of
the action are read and validated, so that such a request gets its 401 rather than the errors of its body, which would
tell it what the action expects.

## Inheritance

A controller can inherit its actions from a base class, abstract or not:

```typescript
import { Get, JsonController, Param } from '@kken94/routing-controllers';

abstract class ReadController<T> {
  protected abstract readonly items: Repository<T>;

  @Get('/')
  list() {
    return this.items.list();
  }

  @Get('/:id')
  getOne(@Param('id') id: number) {
    return this.items.find(id);
  }
}

@JsonController('/tags')
export class TagController extends ReadController<Tag> {
  protected readonly items = tagRepository;
}
```

List the controllers only, not their base classes. For an inherited action, each kind of metadata comes from the nearest
class that declares it: its parameters, its response decorators, its `@UseBefore()` and `@UseAfter()` middlewares, its
interceptors and its `@Authorized()`. A subclass that overrides a method keeps the route of the base class unless it
declares one, and a subclass that declares the route again makes a new action. The decorators of a base class itself,
such as `@UseBefore()` or `@Authorized()`, apply to the actions of its subclasses.

A base class is also the place for the prefix that a group of controllers shares, next to its guard:

```typescript
import { Authorized, Get, JsonController, RoutePrefix } from '@kken94/routing-controllers';

@Authorized('admin')
@RoutePrefix('/admin')
abstract class AdminController {}

@JsonController('/reports')
export class ReportController extends AdminController {
  // GET /admin/reports, for the requests with the role admin.
  @Get('/')
  list() {
    return reports.list();
  }
}
```

The prefixes add up, where every other decorator of a base class gives way to that of a nearer class. The route of an
action is the `routePrefix` of the server, the prefixes from the farthest ancestor down to the controller, the base
route of the controller and the route of the action: the controllers of a `BillingController` with
`@RoutePrefix('/billing')` that extends `AdminController` are under `/admin/billing`. A class takes one
`@RoutePrefix()`: a second one is a `TypeError`.

## Using a service container

Controllers, middlewares and interceptors are created once, with `new` and no arguments. A container can create them
instead, to inject their dependencies:

<!-- not compiled: TypeDI stands for any container here, and this repository does not install it -->

```typescript
import { useContainer } from '@kken94/routing-controllers';
import { Container } from 'typedi';

useContainer(Container);
```

The container is any object with a `get(cls, action)` method, and it is asked on each request, with the action of the
request: `action.request` and `action.response`, and `action.context` on Koa. A container can therefore give each
request its own instances:

```typescript
import type { Request } from 'express';
import type { Action, ClassConstructor } from '@kken94/routing-controllers';
import { useContainer } from '@kken94/routing-controllers';

useContainer({
  get<T>(cls: ClassConstructor<T>, action?: Action): T | undefined {
    if (action === undefined || !requestScoped.has(cls)) return undefined;
    // The request-scoped classes take the request in their constructor.
    const RequestScoped = cls as new (request: Request) => T;
    return new RequestScoped(action.request as Request);
  },
});
```

The library creates the classes with no arguments, so `ClassConstructor` says nothing of the parameters of a
constructor: a container that passes arguments casts the class to the constructor it calls, as above.

When `get` returns `undefined` or `null`, routing-controllers creates the instance itself. When `get` throws, the error
reaches the request, unless `fallbackOnErrors` is `true`: then routing-controllers creates the instance itself.
Containers often throw for classes they do not manage, such as TypeDI for classes without `@Service()`:

<!-- not compiled: TypeDI stands for any container here, and this repository does not install it -->

```typescript
useContainer(Container, { fallbackOnErrors: true });
```

`useContainer(undefined)` goes back to the default.

## Custom parameter decorators

`createParamDecorator` makes a parameter decorator from a function of the action:

```typescript
import type { IncomingHttpHeaders } from 'node:http';
import { createParamDecorator, Get, JsonController } from '@kken94/routing-controllers';

export function TenantId() {
  return createParamDecorator({
    required: true,
    value: action => (action.request as { headers: IncomingHttpHeaders }).headers['x-tenant-id'],
  });
}

@JsonController('/invoices')
export class InvoiceController {
  @Get('/')
  list(@TenantId() tenantId: string) {
    return invoices.list(tenantId);
  }
}
```

The function may return a promise. With `required: true`, a missing value gets a 400. The value is passed as it is,
without conversion or validation.

With `body: true` the function receives the parsed body as its second argument, on any action:

```typescript
import { createParamDecorator, JsonController, Post } from '@kken94/routing-controllers';

const BodyTenant = createParamDecorator({
  body: true,
  required: true,
  value: (_action, body) => {
    const { tenant } = body as { tenant?: unknown };
    return typeof tenant === 'string' ? tenant : undefined;
  },
});

@JsonController('/invoice-searches')
export class InvoiceSearchController {
  @Post('/')
  search(@BodyTenant tenant: string) {
    return invoices.list(tenant);
  }
}
```

Such an action parses its body as one with `@Body()` does, with the same limits and errors, and a request without a body
gives `{}`. The body is parsed once: every parameter of the action that reads it sees the same value. It is what the
client sent, not validated, so check what you read from it. The document of [OpenAPI](#openapi) cannot tell what the
function reads: describe the body with `@OpenAPI({ requestBody })`. Without the option, the function receives no body,
and an action that reads the body in no other way leaves it unparsed.

## OpenAPI

`@kken94/routing-controllers/openapi` writes the OpenAPI 3.1 document of the routes that a server registers. It derives
from [routing-controllers-openapi](https://github.com/epiphone/routing-controllers-openapi) 5.0.1 by Aleksi Pekkala,
under the MIT License: see [LICENSE](LICENSE). Its schemas come from
[`@kken94/class-validator/json-schema`](https://github.com/kKen94/class-validator/blob/main/docs/json-schema.md), and
its only dependency is path-to-regexp 8, the route parser of Express 5 and @koa/router.

`routingControllersToSpec` takes the options of the server, and documents what the server registers from them: the
listed controllers, their inherited actions, the route prefix and `defaults.paramOptions`:

```typescript
import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { routingControllersToSpec } from '@kken94/routing-controllers/openapi';
import { serverOptions } from './server-options.js';

const document = routingControllersToSpec(serverOptions, {
  document: {
    info: { title: 'Shop', version: '1.2.0' },
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
  },
  authorized: [{ bearer: [] }],
});

writeFileSync('openapi.json', JSON.stringify(document, null, 2));
```

Each action gives an operation, with its parameters, its request body and its response, and the classes they use give
the component schemas. A class of `@QueryParams()`, or of another decorator that reads a whole object, gives one
parameter for each of its properties, under the name that the client sends. The paths are the
[routes that the servers register](#base-routes-and-slashes): `@Get('/list')` in `@JsonController('/users/')` is the
path `/users/list`, `@Get()` there `/users/`, and `@Get()` in `@JsonController()` the root, `/`. `@OpenAPI()` changes
the operations of a controller or of an action, and `@ResponseSchema()` describes a response:

```typescript
import { Get, JsonController, Param } from '@kken94/routing-controllers';
import { OpenAPI, ResponseSchema } from '@kken94/routing-controllers/openapi';

@JsonController('/products')
@OpenAPI({ tags: ['Catalog'] })
export class ProductController {
  @Get('/:id')
  @OpenAPI({ summary: 'Read a product', description: 'Answers 404 when the product does not exist.' })
  @ResponseSchema(ProductDto)
  @ResponseSchema(ErrorDto, { statusCode: 404, description: 'No such product' })
  getOne(@Param('id') id: number): ProductDto {
    return catalog.find(id);
  }
}
```

The operationId of an action is `${Controller}.${method}`, here `ProductController.getOne`. Its summary is the method
name in words (`Get one`), and its tag the class name without `Controller`, unless `@OpenAPI()` says otherwise.

Parameter types come from the same place as for the server: the decorator metadata that reflect-metadata reads, or the
`type` option. Load reflect-metadata before the module that generates the document, as you do for the server: when the
type of a parameter is unknown, `routingControllersToSpec` throws a `ParamConfigurationError`, as the server does at
startup.

A parameter with a [schema](#standard-schema) is described by the JSON Schema of its validator, when its library gives
one through Standard JSON Schema, as zod does, and by an open schema otherwise; the bags, such as `@QueryParams()`, give
one parameter per property of an object schema. The definitions of such a schema, its `$defs`, join the component
schemas under their names, with a number added to a name that another schema of the document has, and a schema that
refers to itself, such as a tree, becomes a component named after its parameter, such as `TreeController.create.body`.

### OpenAPI options

| Option        | Default                    | Description                                                                                                                                                                                                                                                |
| ------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `document`    | `openapi: '3.1.1'`, `info` | Merged over the generated document with the [merge rules](#merge-rules). Its `components.schemas` replace the generated schemas of the same name.                                                                                                          |
| `schemas`     | none                       | `classes` to describe besides those the routes use, `classTransformerMetadataStorage`, and the options of the JSON Schema generation: `additionalConverters`, `groups`, `always`, `strictGroups`, `skipMissingProperties`, `inline` and `schemaNameField`. |
| `operation`   | none                       | A patch applied to every operation, before the `@OpenAPI()` of the controller and of the method.                                                                                                                                                           |
| `operationId` | `${Controller}.${method}`  | A function of the route that gives the operationId.                                                                                                                                                                                                        |
| `authorized`  | none                       | The security of the actions with `@Authorized()`: the requirements, or a function of the roles and the route that gives them.                                                                                                                              |
| `onSkip`      | none                       | Called with each action that the document leaves out, and the reason.                                                                                                                                                                                      |

A patch, in `@OpenAPI()` or `operation`, is an object merged into the operation, or a function that receives the
operation and its route, `{ action, path, method }`, and returns the new operation:

<!-- not compiled: a decorator, shown without the class it decorates -->

```typescript
@OpenAPI((operation, route) => ({ ...operation, operationId: `products_${route.method}` }))
```

The patches apply in this order: the `operation` option, then the `@OpenAPI()` of the controller, then that of the
method, each in the order written. The `@ResponseSchema()` entries come before them.

The class-transformer metadata of `@kken94/class-transformer` is used by default, so `@Type()` gives the classes of
nested values and `@Exclude()` and `@Expose()` are followed. With `classTransformer: false` in the server options, it is
not; `schemas.classTransformerMetadataStorage: null` turns it off too.

The schemas describe what the options of the server make of the classes:

|                                                             | Requests                 | Responses                                   |
| ----------------------------------------------------------- | ------------------------ | ------------------------------------------- |
| names, groups, versions and null fields                     | `plainToInstanceOptions` | `instanceToPlainOptions`                    |
| `groups`, `always`, `strictGroups`, `skipMissingProperties` | `validation`             | `responseValidation`, when it holds options |

The four options of the last row, given in `schemas`, take the place of those of the server for both. The options of one
parameter or of one action, such as `transform`, `validate` or `@ResponseClassTransformOptions()`, do not change the
document: a schema describes a class once.

### Merge rules

`@OpenAPI()`, the `operation` option and the `document` option merge their objects into the generated ones:

- objects merge key by key;
- arrays replace, except `parameters`, which merge by `in` and `name`, and the `tags` of the document, which merge by
  `name`;
- a `schema` replaces the generated one instead of merging into it, and a parameter patch with `content` replaces a
  generated `schema`, and the reverse.

<!-- not compiled: an action, shown without its controller class -->

```typescript
@Get('/')
@OpenAPI({ parameters: [{ name: 'page', in: 'query', description: 'From 1', schema: { type: 'integer', minimum: 1 } }] })
list(@QueryParam('page') page?: number) {
  return catalog.list(page ?? 1);
}
```

### Response schemas

`@ResponseSchema(type, options)` takes a class, a built-in type such as `String` or `BigInt`, or the name of a schema
that the `document` option gives. Its options are `statusCode` (the status of the action by default: `@HttpCode()`, else
200), `contentType`, `description` (the reason phrase of the status by default) and `isArray`. Several
`@ResponseSchema()` of one status and media type give a `oneOf`.

An async iterable that goes out as a JSON array is described as any list, with `isArray`. OpenAPI 3.1 has no schema for
the lines of NDJSON nor for server-sent events: give the class of one line, or of the data of one event, as in
`@ResponseSchema(Price)` on an action with `@ContentType('text/event-stream')`.

Every operation describes the error responses of the default error handler, by range, `4XX` and `5XX`: the problem
details of a [JSON action](#request-bodies) as `application/problem+json`, with the `ProblemDetails` and
`ValidationError` component schemas, and the text of the others. An operation that describes a range itself, as
`@ResponseSchema(ErrorDto, { statusCode: '4XX' })`, or a `default` response, keeps its own. A schema named
`ProblemDetails` or `ValidationError` in the `document` option, or a class of that name, describes the bodies instead.
The responses of an `errorFormatter` that changes the bodies are described with `@ResponseSchema()`, or for every
operation with the `operation` option; a function given to it or to `@OpenAPI()` can remove them.

A class used both as a request body and as a response gets one schema, unless the two differ: the response schema then
gets the `Output` suffix, as `AccountOutput`, and so do the classes that refer to it. They differ with an `@Exclude()`
or an `@Expose()` for one direction, with a value that the class gives to a property, which a request can leave out,
with a discriminator, whose name every response has, and with [options](#openapi-options) that the server gives to one
direction.

### Converting to OpenAPI 3.0

The document is OpenAPI 3.1. Tools that read only OpenAPI 3.0 need a conversion. @apiture/openapi-down-convert does most
of it, after a script that rewrites what the converter leaves as it is, or stops at:

```bash
node prepare-openapi-3.0.mjs openapi.json openapi-prepared.json
npx --package=@apiture/openapi-down-convert@0.14.2 -- openapi-down-convert --input openapi-prepared.json --output openapi-3.0.json
```

The script rewrites these constructs of OpenAPI 3.1, which the default converters of
`@kken94/class-validator/json-schema` write:

| Construct                                             | Written by                                                                                       | In OpenAPI 3.0                                                                       |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `not: { type: 'null' }`                               | `@IsDefined()`, `@IsNotEmpty()`                                                                  | left out: a schema rejects null unless it is `nullable`                              |
| `'null'` in `type`, and `{ type: 'null' }` in `anyOf` | `@IsOptional()` and `skipMissingProperties`, `@IsEmpty()`, `@IsIn()` and `@Equals()` with `null` | `nullable: true`; a nested class gets `type: 'object'` and its `$ref` in `allOf`     |
| a list of types                                       | `@IsLatitude()`, `@IsLongitude()`, `@IsIn()` with values of several types                        | `anyOf` with one type each                                                           |
| `const`                                               | `@Equals()`, `@NotEquals()`, the names of a discriminator                                        | `enum` with one value: the converter leaves `0`, `false`, `''` and `null` as `const` |
| a number in `exclusiveMinimum` or `exclusiveMaximum`  | `@IsPositive()`, `@IsNegative()`                                                                 | `minimum` or `maximum`, with `exclusiveMinimum: true` or `exclusiveMaximum: true`    |
| `contentEncoding`                                     | `@IsBase64()`, `@IsBase32()`                                                                     | `format: byte` for base64; left out for the others, at which the converter stops     |
| `contains`                                            | `@ArrayContains()`                                                                               | left out: OpenAPI 3.0 cannot say that a list holds a value                           |
| `prefixItems` with `items: false`                     | `@IsTuple()`                                                                                     | `items` with an `anyOf` of the positions, and `maxItems`: their order is lost        |

The converter then turns `examples` into `example`, and leaves out `contentMediaType`, which `@IsJSON()` and the files
of an upload write (a file keeps its `format: binary`), and `$comment`, `patternProperties`, `propertyNames` and
`unevaluatedProperties`. It takes a property named after one of these keywords, or named `const`, `$id` or `$schema`,
for the keyword, and leaves it out of the schema of its class.

```js
// prepare-openapi-3.0.mjs: node prepare-openapi-3.0.mjs openapi.json openapi-prepared.json
import { readFileSync, writeFileSync } from 'node:fs';

// The values that are data, not schemas.
const DATA = new Set(['example', 'examples', 'default', 'const', 'enum']);
// The objects whose keys are names, such as those of the properties of a schema, not keywords.
const NAMES = new Set([
  ...['properties', 'patternProperties', 'dependentSchemas', '$defs', 'schemas', 'paths', 'webhooks', 'pathItems'],
  ...['responses', 'parameters', 'requestBodies', 'headers', 'content', 'encoding', 'links', 'callbacks'],
  ...['securitySchemes', 'scopes', 'variables', 'mapping'],
]);
const isNullType = schema =>
  typeof schema === 'object' && schema !== null && Object.keys(schema).length === 1 && schema.type === 'null';

function prepare(value, names = false) {
  if (Array.isArray(value)) return value.map(item => prepare(item));
  if (typeof value !== 'object' || value === null) return value;
  if (names) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, prepare(item)]));
  const schema = { ...value };
  // A schema rejects null unless it is nullable.
  if (isNullType(schema.not)) delete schema.not;
  if (Array.isArray(schema.anyOf) && schema.anyOf.some(isNullType)) {
    const members = schema.anyOf.filter(member => !isNullType(member));
    delete schema.anyOf;
    // nullable needs a type beside it, and the schema of a class is an object.
    if (members.length > 1) schema.anyOf = members;
    else Object.assign(schema, members[0].$ref === undefined ? members[0] : { type: 'object', allOf: members });
    schema.nullable = true;
  }
  // A tuple becomes a list of its length, whose items match any of its positions.
  if (Array.isArray(schema.prefixItems) && schema.items === false) {
    schema.items = { anyOf: schema.prefixItems };
    schema.maxItems = schema.prefixItems.length;
    delete schema.prefixItems;
  }
  for (const [key, item] of Object.entries(schema)) {
    if (!DATA.has(key) && !key.startsWith('x-')) schema[key] = prepare(item, NAMES.has(key));
  }
  if ('const' in schema) {
    schema.enum = [schema.const];
    delete schema.const;
  }
  // One type per schema, and nullable for null.
  if (Array.isArray(schema.type) || schema.type === 'null') {
    const types = [schema.type].flat();
    const others = types.filter(type => type !== 'null');
    if (others.length < types.length) schema.nullable = true;
    delete schema.type;
    const anyOf = others.map(type => ({ type }));
    if (others.length === 1) schema.type = others[0];
    else if (others.length > 1 && schema.anyOf === undefined) schema.anyOf = anyOf;
    else if (others.length > 1) schema.allOf = [...(schema.allOf ?? []), { anyOf }];
  }
  // Booleans that make minimum and maximum exclusive.
  if (typeof schema.exclusiveMinimum === 'number') {
    if (schema.minimum > schema.exclusiveMinimum) delete schema.exclusiveMinimum;
    else Object.assign(schema, { minimum: schema.exclusiveMinimum, exclusiveMinimum: true });
  }
  if (typeof schema.exclusiveMaximum === 'number') {
    if (schema.maximum < schema.exclusiveMaximum) delete schema.exclusiveMaximum;
    else Object.assign(schema, { maximum: schema.exclusiveMaximum, exclusiveMaximum: true });
  }
  if (schema.contentEncoding === 'base64') schema.format ??= 'byte';
  delete schema.contentEncoding;
  delete schema.contains;
  return schema;
}

const [input, output] = process.argv.slice(2);
writeFileSync(output, JSON.stringify(prepare(JSON.parse(readFileSync(input, 'utf8'))), null, 2) + '\n');
```

Tools that need Swagger 2.0 take it from the 3.0 document, through a converter from 3.0 to 2.0.

### Importing into Amazon API Gateway

The REST API import of Amazon API Gateway reads OpenAPI 3.0, but
[not all of it](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-known-issues.html): for
example, it does not support `nullable`, which the conversion above writes for every `@IsOptional()`. One more script
leaves out of the 3.0 document what the import does not support:

```bash
node prepare-api-gateway.mjs openapi-3.0.json openapi-gateway.json
```

The result says less than the document, and never something else: what the server accepts still matches its schemas.

| In the 3.0 document                                                            | For API Gateway                                                                                                                                 |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `nullable: true`                                                               | the schema loses its `type`, `enum`, `allOf`, `anyOf`, `oneOf` and `not`, which would refuse null                                               |
| `exclusiveMinimum: true`                                                       | left out: `minimum` then accepts the limit too                                                                                                  |
| `allOf`, `anyOf`, `oneOf` or `not` with a `$ref`                               | left out, and so are a `oneOf` and a `not` whose schemas lose something: they would refuse more                                                 |
| `default`, `deprecated`, `discriminator`, `example`, `examples` and `readOnly` | left out                                                                                                                                        |
| the formats `int32`, `int64` and `decimal`                                     | left out                                                                                                                                        |
| the responses `4XX`, `5XX` and `default`                                       | left out: the response of a method has [a status of three digits](https://docs.aws.amazon.com/apigateway/latest/api/API_PutMethodResponse.html) |
| the schema of a response that is not an object, an array or a `$ref`           | left out                                                                                                                                        |

```js
// prepare-api-gateway.mjs: node prepare-api-gateway.mjs openapi-3.0.json openapi-gateway.json
import { readFileSync, writeFileSync } from 'node:fs';

// What the import does not support.
const KEYWORDS = 'default deprecated discriminator example examples exclusiveMinimum nullable readOnly'.split(' ');
const FORMATS = ['int32', 'int64', 'decimal'];
const COMPOSITIONS = ['allOf', 'anyOf', 'oneOf', 'not'];
// The parts that hold no schema, and the objects whose keys are names, not keywords.
const DATA = ['enum', 'security', 'servers'];
const NAMES = [
  ...['properties', 'schemas', 'paths', 'responses', 'parameters', 'requestBodies', 'headers', 'content', 'encoding'],
  ...['links', 'callbacks', 'securitySchemes', 'scopes'],
];

function relax(value, names = false) {
  if (Array.isArray(value)) return value.map(item => relax(item));
  if (typeof value !== 'object' || value === null) return value;
  if (names) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, relax(item)]));
  const relaxed = {};
  for (const [key, item] of Object.entries(value)) {
    if (DATA.includes(key) || key.startsWith('x-')) relaxed[key] = item;
    else if (!KEYWORDS.includes(key)) relaxed[key] = relax(item, NAMES.includes(key));
  }
  if (FORMATS.includes(relaxed.format)) delete relaxed.format;
  for (const key of COMPOSITIONS.filter(key => key in relaxed)) {
    const text = JSON.stringify(relaxed[key]);
    // With schemas that accept more, oneOf and not would refuse more.
    const isStricter = (key === 'oneOf' || key === 'not') && text !== JSON.stringify(value[key]);
    if (isStricter || text.includes('"$ref":')) delete relaxed[key];
  }
  // Without nullable, each of these would refuse null.
  if (value.nullable === true) for (const key of ['type', 'enum', ...COMPOSITIONS]) delete relaxed[key];
  return relaxed;
}

const [input, output] = process.argv.slice(2);
const document = relax(JSON.parse(readFileSync(input, 'utf8')));
for (const { responses = {} } of Object.values(document.paths).flatMap(path => Object.values(path))) {
  for (const [status, { content = {} }] of Object.entries(responses)) {
    if (!/^\d{3}$/.test(status)) delete responses[status];
    for (const media of Object.values(content)) {
      const { $ref, type } = media.schema ?? {};
      if ($ref === undefined && type !== 'object' && type !== 'array') delete media.schema;
    }
  }
}
writeFileSync(output, JSON.stringify(document, null, 2) + '\n');
```

The script follows that page of the AWS documentation; the tests of this library do not run an import. The page also has
rules that only the application can follow: security schemes of type `apiKey` only, names of schemas with only letters
and digits, and path parameters that fill their whole segment.

### OpenAPI limits

- Interfaces, `any` and `unknown` describe nothing: give such parameters a `type`, and such responses a
  `@ResponseSchema()`.
- Regular expression routes, `@All()` and methods outside the eight of OpenAPI are left out, and reported to `onSkip`.
- A wildcard such as `*path` is one parameter, though it matches several segments. Optional parts give one path for each
  combination, where every parameter is required.
- Express and @koa/router match paths in any case by default, while OpenAPI paths are case-sensitive: two actions on
  `/Users` and `/users` are two paths in the document, though one of them never answers.
- A `@Body()` of a `@Controller()` is described as `application/json`, though Express parses it as text. Describe it
  with `@OpenAPI({ requestBody })`.
- An action that reads the body only with `@RawBody()` is described with a body of any media type, `*/*`. Give its
  format with a function, `@OpenAPI(operation => ({ ...operation, requestBody }))`: an object would add its media types
  to that one.
- A class of `@QueryParams()` whose discriminator [chooses among other classes](#one-of-several-classes) gives no
  parameter, since OpenAPI has no form for it: describe them with `@OpenAPI({ parameters })`.
- A property with the class of another library, such as an `ObjectId`, has an empty schema: its JSON is known to that
  library alone. Say it with [`@JSONSchema()`](#values-of-other-libraries).
- A path ends with a slash when the route that the server registers does: `/users/` for `@Get('/')` under a base route,
  or for `@Get()` under one that ends with a slash.
- The document describes the requests that a default router answers. Two actions on `/users` and `/users/` are refused,
  since that router gives the requests of both to the first one, though a [strict router](#strict-routers) tells them
  apart. A route whose parts are all optional, such as `@Get('{/:id}')` without a base route or a prefix, has the path
  `/`, which a strict router does not answer.
- Summaries and tags split names into words by case: `getHTTPResponse` becomes `Get http response`.

## Differences between the drivers

Both drivers follow the same rules, with these differences:

- `@State()` and `@Ctx()` are for Koa, and error middlewares (`error()`) for Express.
- Both parse only JSON bodies for JSON actions. For the others, Express parses text bodies, and Koa JSON and form bodies
  with @koa/bodyparser. A JSON action opts in to forms through the options of `@Body()` on Koa, and through a
  middleware, such as `express.urlencoded()`, on Express ([Request bodies](#request-bodies)).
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
  both ([Strict routers](#strict-routers)).
- A route parameter that is not valid percent-encoding gets a 400 on both drivers. In an application of your own, given
  to `useExpressServer`, Express's router raises it before any step of routing-controllers, so that it goes on to the
  error middlewares of the application; on Koa, and in what `createExpressServer` and `createExpressRouter` create,
  routing-controllers answers it.
- Koa normalizes an absolute redirect URL: `http://example.com` becomes `http://example.com/`.
- The `after` middlewares run once the response is out on Express, where `getResponseBody()` gives what was sent, and
  before its body goes out on Koa, where `context.body` holds it ([The order of a request](#the-order-of-a-request)).
- An `@UseAfter()` middleware that fails after the action: Express has sent the answer, so it keeps it, and the error
  goes to [`onLateError`](#errors-after-the-response-started), not to the `errorFormatter`. Koa sends nothing before its
  middlewares end, so it answers the error instead, through the `errorFormatter`.
- A stream or an async iterable that fails after its first byte: Express closes the connection and gives the error to
  `onLateError`; Koa closes it and emits `error` on the application, as it does, with the code
  `ERR_STREAM_PREMATURE_CLOSE`, for each client that leaves before the end.
- The settings `json replacer` and `json escape` of an Express application hold for each value of an async iterable, as
  for every result that goes out as JSON; `json spaces` does not. Koa has no such settings.
- The requests that no route matches: `createKoaServer` answers them as the other errors of the server, with a 404, a
  405 or a 501; on Express, register [`notFoundHandler()`](#errors-that-no-action-answers) after your routes, which
  always answers problem details, even on a server whose actions are text.
- With `defaultErrorHandler: false`, errors go to the error middlewares of Express, and are rethrown on Koa.

## Extension points

The root entry exports what the drivers of the library are built from: for a driver of another framework, and for the
tools that read what the decorators declare.

### The action of a request

The checkers, the interceptors, the container, the custom parameter decorators and the error hooks receive the `Action`
of the request: its `request` and `response`, its `context` on Koa, and `next`. Its type parameters give the types of
these objects, `Action<Req = unknown, Res = unknown, Ctx = unknown>`. The library serves either framework, so the
actions it hands out are plain `Action`s, whose objects are `unknown`: the code that reads them casts them to the types
of its framework, as `action.request as Request` with the `Request` of Express. Code that knows its framework, such as a
driver, types them with the type arguments, as `Action<Request, Response>`.

### Drivers

A driver connects the library to a framework. `ExpressDriver` and `KoaDriver` extend `BaseDriver`, and so does a driver
of your own, which implements its abstract methods:

| Method                                    | What the library calls it for                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `initialize()`                            | Setting up the application, once, before anything is registered.                                   |
| `registerMiddleware(middleware, options)` | Each global middleware: those of `'before'` before the controllers, those of `'after'` after them. |
| `registerAction(action, execute)`         | Each action: `execute(action)` runs it for a request, and returns what the handlers return.        |
| `registerRoutes()`                        | Once, after the actions.                                                                           |
| `getParamFromRequest(action, param)`      | Reading the value of a parameter from the request, `undefined` when the request has none.          |
| `handleSuccess(result, action, options)`  | Sending the result of an action.                                                                   |
| `handleError(error, action, options)`     | Answering an error; `action` is `undefined` for the errors of the global middlewares.              |

`createServer(driver, options)` registers the controllers, middlewares and interceptors of the options with a driver, as
`createExpressServer` and `createKoaServer` do, and returns its `app`, typed as the driver declares it.
`createExecutor(driver, options)` registers them and returns nothing:

```typescript
import { BaseDriver, createServer, Get, JsonController, Param } from '@kken94/routing-controllers';
import type { Action, ActionMetadata, ParamMetadata } from '@kken94/routing-controllers';

interface MemoryRequest {
  params: Record<string, string>;
}

// A driver that keeps the routes in a map, as a test of the controllers can.
class MemoryDriver extends BaseDriver {
  declare app: Map<string, (action: Action) => Promise<unknown>>;

  constructor() {
    super();
    this.app = new Map();
  }

  initialize(): void {
    // A framework would be set up here.
  }

  registerMiddleware(): void {
    // This driver takes no middlewares.
  }

  registerAction(action: ActionMetadata, execute: (action: Action) => Promise<unknown>): void {
    const route = action.fullRouteWithPrefix(this.routePrefix);
    this.app.set(`${action.type.toUpperCase()} ${String(route)}`, execute);
  }

  registerRoutes(): void {
    // The map holds the routes already.
  }

  getParamFromRequest(action: Action<MemoryRequest>, param: ParamMetadata): unknown {
    return param.name === undefined ? undefined : action.request.params[param.name];
  }

  handleSuccess(result: unknown): unknown {
    return result;
  }

  handleError(error: unknown): unknown {
    throw error;
  }
}

@JsonController('/items')
class ItemController {
  @Get('/:id')
  one(@Param('id') id: number) {
    return { id };
  }
}

const routes = createServer(new MemoryDriver(), { controllers: [ItemController] });
const item = await routes.get('GET /items/:id')?.({ request: { params: { id: '7' } }, response: {} });
console.log(item); // { id: 7 }
```

`BaseDriver` holds what the two drivers share, in protected methods that a driver calls or overrides:
`transformResult(result, action, options)` turns a result into a plain object with class-transformer, and
`checkResponse(result, action, options)` applies the `responseValidation` option to it, where `options` is the `Action`
of the request, which the transforms and the rules receive; `openValues` opens an async iterable as a stream of bytes in
the format of the response, with the JSON that `jsonText` gives for each value, `authorize` runs the
`authorizationChecker`, and `errorResponse` builds the response of an error with the `errorFormatter`. Its public hooks
have defaults: `findParamProblem(param)` refuses at startup a parameter that the driver cannot read,
`isBodyUnread(action)` tells that no parser read the body of a request, which a JSON action that parses the body, or any
action that also has `@RawBody()`, then answers with a 415, and `registerErrorHandler()` registers what runs after every
route, such as a default error handler. A driver gives the errors of the steps that check a request before its action,
such as its middlewares and the authorization check, to `markRequestError(error)`: the default error handler then
answers the 4xx `status` that such an error carries, as the 401 of express-jwt, where an error of the action with one,
which may describe a request that the action sent to another server, gets a 500.

### Metadata

The decorators record what they declare in the storage that `getMetadataArgsStorage()` returns. Its arrays,
`controllers`, `routePrefixes`, `actions`, `params`, `responseHandlers`, `uses`, `useInterceptors`, `middlewares`,
`interceptors` and `openApis`, hold objects of the types `ControllerMetadataArgs`, `ActionMetadataArgs`,
`ParamMetadataArgs` and so on, which its `filter*` methods select by class, and a decorator of your own can push to them
as those of the library do. When a server starts, the library builds the metadata classes from them for the listed
classes: `ControllerMetadata`, `ActionMetadata`, `ParamMetadata`, `UseMetadata`, `MiddlewareMetadata`,
`InterceptorMetadata` and `ResponseHandlerMetadata`, which the drivers receive. A field that only some decorators give
is optional, such as the `name` of a `ParamMetadata`, which `@Body()`, `@QueryParams()` and the decorators of
`createParamDecorator()` leave out.

The metadata is plain data on `globalThis`, under `Symbol.for('@kken94/routing-controllers.metadata-args-storage.v2')`,
which every copy of 2.x loaded in one process shares, such as the ESM and the CommonJS build or two installs of 2.x.
Each copy reads and changes it through a storage of its own, whose arrays are those of the shared data: a storage cannot
replace them, and `reset()` empties them for every copy. Within 2.x the shape of this data only gains fields. The
metadata of 1.x is apart, under `.v1`: a server of 2.x does not read it, and refuses at startup a controller that 1.x
decorated.

The container of `useContainer()` is kept in the same way, under
`Symbol.for('@kken94/routing-controllers.container.v1')`, with a shape that 2.0 did not change, so that the servers of
both share it, as they share the identity of the error classes. A value of another shape under one of these keys makes
the library throw a `TypeError` instead of replacing it.

## Decorators reference

Controllers:

| Decorator                           | Description                                                                                   |
| ----------------------------------- | --------------------------------------------------------------------------------------------- |
| `@Controller(route?, options?)`     | A controller whose results are sent as the framework sends them.                              |
| `@JsonController(route?, options?)` | A controller that answers JSON.                                                               |
| `@RoutePrefix(prefix)`              | A path in front of the base route of a controller, or of the controllers that extend a class. |

The options of the controllers and of the route decorators are `transformRequest` and `transformResponse`.

Actions:

| Decorator                                                                  | Description                                                            |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `@Get`, `@Post`, `@Put`, `@Patch`, `@Delete`, `@Head` (`route?, options?`) | An action for one method.                                              |
| `@All(route?, options?)`                                                   | An action for every method.                                            |
| `@Method(method, route?, options?)`                                        | An action for any method, such as `'options'`.                         |
| `@HttpCode(code)`                                                          | The status of a successful response.                                   |
| `@OnNull(codeOrError)`, `@OnUndefined(codeOrError)`                        | The status, or the error to throw, for a `null` or `undefined` result. |
| `@ContentType(type)`                                                       | The Content-Type of a successful response, and the format of its body. |
| `@Header(name, value)`                                                     | A header of a successful response.                                     |
| `@Location(url)`                                                           | The Location header.                                                   |
| `@Redirect(url)`                                                           | A redirect, filled from the result.                                    |
| `@Render(template)`                                                        | A rendered template.                                                   |
| `@ResponseClassTransformOptions(options)`                                  | The options of `instanceToPlain` for the result.                       |

Middlewares, interceptors and authorization:

| Decorator                                         | Description                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------------- |
| `@Middleware({ type, priority? })`                | A global middleware, `'before'` or `'after'`.                                   |
| `@Interceptor({ priority? })`                     | A global interceptor, or the priority of one that `@UseInterceptor()` attaches. |
| `@UseBefore(...middlewares)`                      | Middlewares before an action, or the actions of a controller.                   |
| `@UseAfter(...middlewares)`                       | Middlewares after an action, or the actions of a controller.                    |
| `@UseInterceptor(...interceptors, { priority? })` | Interceptors of an action, or of the actions of a controller.                   |
| `@Authorized(roles?)`                             | Restricts an action, or a controller, to the authorized requests.               |

Parameters: see [Parameters](#parameters). OpenAPI: `@OpenAPI(patch)` and `@ResponseSchema(type, options?)`, see
[OpenAPI](#openapi).

## Development

Development needs Node.js `^22.22.1 || >=24`, because lint-staged 17 needs Node.js 22.22.1 or later and ESLint 10 does
not support Node.js 23. The range is declared in `devEngines`, so npm 11 stops `npm ci` and `npm run` on another
version; `.nvmrc` names the version used day to day.

TypeScript is pinned to `~6.0.3`, because typescript-eslint 8 supports TypeScript below 6.1 and ts-jest 29 below 7.

```bash
npm ci
npm run verify
```

`npm run verify` runs the checks that need nothing but the repository: Prettier, ESLint and secretlint on every file,
Knip on the files, exports and dependencies that nothing uses, the pins of the GitHub Actions, the length of the release
notes that CHANGELOG.md gives, the licenses of the production dependencies, the type checks of the sources, the tests,
the public types and the scripts, the TSDoc comments through TypeDoc, the tests with their coverage floors, the build,
and the package checks: publint, `scripts/check-builds.mjs`, which loads both builds as an application would, serves a
request through each driver of each build, runs Are the Types Wrong on the packed tarball, holds its size budget and
installs it in a new project that fails on any install script in its package.json, and the TypeScript examples of this
README, compiled against the build.

CI runs the same checks and, besides them, the dependency audit, the tests on Node.js 22.12.0 and on the newest 22, 24
and 26, the type checks and the tests with the lowest version of each peer dependency, whose audit fails on any advisory
of moderate severity or more, and a clean install of the packed package that checks the README examples and every entry
with TypeScript 5.6.3, 6.0 and 7, and loads it and creates a server with each driver on Node.js 22.12.0, Bun and Deno,
and actionlint and zizmor on `.github/workflows`. `npm run test:mutation` runs the mutation tests of Stryker, which CI
also runs once a month; they only report. The git hooks, the release steps and what each check expects are in
[CONTRIBUTING.md](CONTRIBUTING.md).

The tests in `test/functional` start real servers on free ports, most of them on both drivers; `test/unit` holds the
tests of single modules, `test/openapi` those of the OpenAPI entry, and `test/types` the checks of the public types. The
tests connect only within the machine: a connection to any other host fails, and fails the test that tried it.

ESLint caps a file at 400 lines and a function at 50, blank lines and comments aside; the tests are exempt. The specs
directly in `test/` check the project itself: the names and folders of the files (`naming.spec.ts`, with the settings of
this repository in `naming.config.ts`), and that no module of `src/` imports itself through other modules
(`import-cycles.spec.ts`). Jest runs the tests of each file in a random order and prints its seed, which
`npm test -- --seed=<seed>` repeats. The tests run in the America/St_Johns time zone unless `TZ` names another one, and
CI runs them once more in UTC.

## Release notes

See the [changelog](https://github.com/kKen94/routing-controllers/blob/main/CHANGELOG.md).
