# Controllers

How to write the classes and the routes that answer requests, how they are put together with prefixes and base classes,
and how to use the request and the response of the framework. For the values that an action receives, see
[Parameters](parameters.md), and for what it returns [Responses](responses.md).

`@JsonController()` declares a controller whose actions answer JSON: results are serialized, request bodies are parsed
as JSON, and only JSON ([Request bodies](parameters.md#request-bodies)), and errors are answered as JSON.
`@Controller()` declares one whose results are sent as the framework sends them: a string as HTML on Express, an object
as JSON. Both take a base route for their actions.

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
[container](containers.md) gives its instances.

## Routes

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

## Route order and the prefix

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

## Base routes and slashes

The base route of a controller goes in front of the route of each of its actions, by the same rules on both drivers, in
the metadata of the action and in the paths of [`routingControllersToSpec`](openapi.md):

| Base route                      | Route of the action                    | Answers                  |
| ------------------------------- | -------------------------------------- | ------------------------ |
| `/users`, `users`               | `@Get('/list')`, `@Get()`              | `/users/list`, `/users`  |
|                                 | `@Get(/^\/(\d+)$/)`, `@Get(/^(\d+)$/)` | `/users/42`, `/users42`  |
| `/users/`, `users/`, `/users//` | `@Get('/list')`, `@Get()`              | `/users/list`, `/users/` |
|                                 | `@Get(/^\/(\d+)$/)`, `@Get(/^(\d+)$/)` | `/users/42`, `/users/42` |
| `/`, `//`                       | `@Get('/list')`, `@Get()`              | `/list`, `/`             |
|                                 | `@Get(/^\/(\d+)$/)`, `@Get(/^(\d+)$/)` | `/42`, `/42`             |
| none                            | `@Get('/list')`, `@Get()`              | `/list`, `/`             |
|                                 | `@Get(/^\/(\d+)$/)`, `@Get(/^(\d+)$/)` | `/42`, nothing           |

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

## Strict routers

A default router ignores a trailing slash, and a strict router answers a string route only as it is written. The router
is strict when `useExpressServer` takes an application with the `strict routing` setting, or an
`express.Router({ strict: true })`, and when [`KoaDriver`](server.md#koa) takes a `new Router({ strict: true })` of
@koa/router. The answers are the same on both drivers:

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

## The request and the response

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
