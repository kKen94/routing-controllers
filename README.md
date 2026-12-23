# @kken94/routing-controllers

[![CI](https://github.com/kKen94/routing-controllers/actions/workflows/continuous-integration-workflow.yml/badge.svg)](https://github.com/kKen94/routing-controllers/actions/workflows/continuous-integration-workflow.yml)
[![npm version](https://img.shields.io/npm/v/@kken94/routing-controllers)](https://www.npmjs.com/package/@kken94/routing-controllers)

Makes the routes of an Express or Koa server from classes, whose methods receive converted and validated values.

```typescript
import 'reflect-metadata';
import { IsEmail, Length } from '@kken94/class-validator';
import { Body, Get, JsonController, Param, Post } from '@kken94/routing-controllers';
import { createExpressServer } from '@kken94/routing-controllers/express';

class NewUser {
  @Length(1, 50)
  name!: string;
  @IsEmail()
  email!: string;
}

@JsonController('/users')
class UserController {
  @Get('/:id')
  getOne(@Param('id') id: number) {
    return { id, name: 'Ada' };
  }
  @Post('/')
  create(@Body() user: NewUser) {
    return { id: 2, name: user.name };
  }
}

createExpressServer({ controllers: [UserController] }).listen(3000);
// GET /users/1 answers { "id": 1, "name": "Ada" }: the id is a number, and GET /users/ada is a 400.
// POST /users with { "name": "Bo", "email": "bo" } is a 400: Request body is invalid: email (isEmail)
```

This is a maintained fork of [routing-controllers](https://github.com/typestack/routing-controllers), with the same
decorators, and of [routing-controllers-openapi](https://github.com/epiphone/routing-controllers-openapi).

## Why this fork

The same code, with each package, on Express:

| When you                                                              | routing-controllers 0.11.3                 | This package, 2.0                           |
| --------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------- |
| receive a list where an action takes one object                       | it reaches the action, not validated       | a 400                                       |
| throw an `Error` that is no `HttpError`                               | the client gets its message and its fields | the client gets `Internal Server Error`     |
| return the user, not `true`, from the `authorizationChecker`          | every user is allowed                      | nobody is: only `true` allows a request     |
| inherit an action with `@Param('id')` from a base class               | the `id` is `undefined`                    | the `id`                                    |
| receive `?limit=1&limit=2` for `limit: number`                        | the action gets `[1, 2]`                   | a 400                                       |
| return a stream that fails                                            | the process stops                          | a 500, or a cut response once it started    |
| return the values of an `async *` method, such as the rows of a query | the client gets `{}`                       | a JSON array, NDJSON or server-sent events  |
| install it                                                            | Express 4 and Koa, both: 28 MB             | only the one you use: 6.6 MB with Express 5 |

Measured on 23 December 2026 with routing-controllers 0.11.3 (5 August 2025), Express 4.22 and Node.js 24.

## Install

For Express 5:

```bash
npm install @kken94/routing-controllers @kken94/class-transformer @kken94/class-validator reflect-metadata express
npm install --save-dev typescript @types/express @types/node
```

For Koa 3, put `koa @koa/router @koa/bodyparser` in place of `express`, and `@types/koa` in place of `@types/express`.
Then set the decorators in `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "es2022",
    "module": "nodenext",
    "types": ["node"],
    "strict": true,
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true
  }
}
```

The decorators need `experimentalDecorators`: the standard decorators of TypeScript have none for parameters.

Save the example above as `index.ts`, compile it with `npx tsc`, and run `node index.js`. tsx and esbuild do not record
the types of the parameters: [Setup][setup] says what to do there, and has swc, Vitest and Jest.

## Controllers and parameters

A `@JsonController()` answers JSON, and a `@Controller()` text or HTML. Each parameter takes its value from the request,
converted to its type:

```typescript
import { Get, HeaderParam, JsonController, QueryParam } from '@kken94/routing-controllers';

@JsonController('/posts')
export class PostController {
  @Get('/')
  list(@QueryParam('page') page?: number, @HeaderParam('x-tenant') tenant?: string) {
    return { page: page ?? 1, tenant };
  }
}
```

An action that returns nothing answers a 404, or the status of its `@OnUndefined(204)`. [Controllers][controllers] has
the syntax of the routes and inheritance, [Parameters][parameters] bodies, uploads, sessions and raw bytes, and
[Responses][responses] statuses, headers and redirects.

## Validation

A parameter whose type is a class is made into an instance and validated, before the action runs. The options of the
server hold for every parameter:

```typescript
import { createExpressServer } from '@kken94/routing-controllers/express';

// A property without a rule is a 400.
createExpressServer({ controllers: [UserController], validation: { whitelist: true, forbidNonWhitelisted: true } });
```

[Validation and transformation][validation] has the errors, groups, names such as `first_name`, and zod.

## Errors

Throw an `HttpError`, or one of its subclasses, to choose the status. `throw new NotFoundError('No such order.')`
answers a 404 with the problem details of [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html):

```json
{ "type": "about:blank", "title": "Not Found", "status": 404, "detail": "No such order.", "name": "NotFoundError" }
```

Any other error is a 500 that tells the client nothing. [Errors][errors] shows how to log errors, and how to change the
answers.

## Middlewares and interceptors

A middleware runs before or after the actions, and an interceptor changes what they return:

```typescript
import type { NextFunction, Request, Response } from 'express';
import { Middleware } from '@kken94/routing-controllers';
import { createExpressServer } from '@kken94/routing-controllers/express';

@Middleware({ type: 'before' })
class RequestLog {
  use(request: Request, response: Response, next: NextFunction): void {
    console.log(request.method, request.path);
    next();
  }
}

createExpressServer({ controllers: [UserController], middlewares: [RequestLog] });
```

[Middlewares and interceptors][middlewares-and-interceptors] also has the order of the steps of a request.

## Authorization

`@Authorized()` restricts an action or a controller to the requests that your checker allows:

```typescript
import type { Request } from 'express';
import { Authorized, Delete, JsonController } from '@kken94/routing-controllers';
import { createExpressServer } from '@kken94/routing-controllers/express';

@JsonController('/account')
class AccountController {
  @Delete('/')
  @Authorized('admin') // 403 for a user without the role
  close() {
    return { closed: true };
  }
}

createExpressServer({
  controllers: [AccountController],
  authorizationChecker: async (action, roles) => {
    // Your function: it verifies the token, and finds its user.
    const user = await userFromToken((action.request as Request).headers.authorization);
    return user !== undefined && roles.every(role => user.roles.includes(role));
  },
});
```

[Authorization][authorization] has `@CurrentUser()`, the roles of a controller and the header of a 401.

## Streams and server-sent events

An `async *` method sends its values one at a time, as the client reads them:

```typescript
import { ContentType, Get, JsonController } from '@kken94/routing-controllers';

@JsonController('/numbers')
export class NumberController {
  @Get('/') // [{"value":1},{"value":2}]
  async *list() {
    yield { value: 1 };
    yield { value: 2 };
  }
  @Get('/events') // for the EventSource of a browser
  @ContentType('text/event-stream')
  async *events() {
    yield { event: 'number', data: { value: 1 } };
  }
}
```

[Responses][responses] also has files, NDJSON, and what happens when the client leaves.

## OpenAPI

The options of the server also give its OpenAPI 3.1 document, with the schemas of the classes and their rules:

```typescript
import { routingControllersToSpec } from '@kken94/routing-controllers/openapi';

const info = { title: 'Users', version: '1.0.0' };
const document = routingControllersToSpec({ controllers: [UserController] }, { document: { info } });
```

[OpenAPI][openapi] has the descriptions, the schemas of the responses, and the conversion to OpenAPI 3.0.

## With the other two packages

- [`@kken94/class-transformer`](https://github.com/kKen94/class-transformer) makes the instances of the parameters, and
  hides and renames properties in the answers.
- [`@kken94/class-validator`](https://github.com/kKen94/class-validator) has the rules.

Use the three at the same major version, and import the decorators of your classes from these two: the rules of the
original `class-validator` are not seen, and the server stops when it starts.

## Guides

| Guide                                                        | What it answers                                                                                           |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| [Setup][setup]                                               | What do I install for Express or Koa, uploads and CORS? Which settings does my compiler need?             |
| [Servers][server]                                            | Which options are there? How do I add it to my own application? Express or Koa?                           |
| [Controllers][controllers]                                   | How do I write routes, prefixes and base classes, and use the request and the response?                   |
| [Parameters][parameters]                                     | How do I read a query, a body, a file, a cookie, a session? How is it converted?                          |
| [Responses][responses]                                       | How do I set a status, a header or a cookie, redirect, stream, send events, validate what goes out?       |
| [Middlewares and interceptors][middlewares-and-interceptors] | How do I run code before or after an action? In which order?                                              |
| [Errors][errors]                                             | What does the client get? How do I log errors, answer a 404, or change the format?                        |
| [Validation and transformation][validation]                  | How do I use groups, unions, zod, `snake_case` names, or the user in a rule?                              |
| [Authorization][authorization]                               | How do I check a token and roles, and get the current user?                                               |
| [Service containers][containers]                             | How do I inject services, one for the server or one for each request?                                     |
| [OpenAPI][openapi]                                           | How do I make a Swagger document, also in OpenAPI 3.0 or for Amazon API Gateway?                          |
| [Extending the library][extending]                           | How do I write a parameter decorator, or a driver? How do I read the metadata?                            |
| [Decorators][decorators]                                     | Which decorators are there, and what do they take?                                                        |
| [Recipes][recipes]                                           | How do I send a file, check a webhook, page a list, show Swagger UI, test a controller, log a request id? |

## Migrating

- [From routing-controllers 0.11](https://github.com/kKen94/routing-controllers/blob/main/MIGRATION.md#from-011), with
  Express 5 or Koa 3 and the other two packages, in one go.
- [From 1.x](https://github.com/kKen94/routing-controllers/blob/main/MIGRATION.md#from-1x) of this package.

The [changelog](https://github.com/kKen94/routing-controllers/blob/main/CHANGELOG.md) lists the changes of each version.

## Requirements and stability

Node.js 22.12 or later, TypeScript 5.6 or later, and Express 5 or Koa 3. The only dependency is
[path-to-regexp](https://github.com/pillarjs/path-to-regexp). There is an ESM and a CommonJS build.

It follows [Semantic Versioning](https://semver.org/): removing or changing what these documents describe, breaking code
that compiled, or raising a requirement comes only in a major version.

## Contributing

[CONTRIBUTING.md](https://github.com/kKen94/routing-controllers/blob/main/CONTRIBUTING.md) has the steps. Report a
vulnerability privately, as [SECURITY.md](https://github.com/kKen94/routing-controllers/blob/main/SECURITY.md) says.

## Credits and licence

By the [TypeStack contributors](https://github.com/typestack/routing-controllers/graphs/contributors), and the OpenAPI
part by Aleksi Pekkala and the contributors of routing-controllers-openapi. Released under the
[MIT License](https://github.com/kKen94/routing-controllers/blob/main/LICENSE).

[setup]: https://github.com/kKen94/routing-controllers/blob/main/docs/setup.md
[server]: https://github.com/kKen94/routing-controllers/blob/main/docs/server.md
[controllers]: https://github.com/kKen94/routing-controllers/blob/main/docs/controllers.md
[parameters]: https://github.com/kKen94/routing-controllers/blob/main/docs/parameters.md
[responses]: https://github.com/kKen94/routing-controllers/blob/main/docs/responses.md
[middlewares-and-interceptors]:
  https://github.com/kKen94/routing-controllers/blob/main/docs/middlewares-and-interceptors.md
[errors]: https://github.com/kKen94/routing-controllers/blob/main/docs/errors.md
[validation]: https://github.com/kKen94/routing-controllers/blob/main/docs/validation.md
[authorization]: https://github.com/kKen94/routing-controllers/blob/main/docs/authorization.md
[containers]: https://github.com/kKen94/routing-controllers/blob/main/docs/containers.md
[openapi]: https://github.com/kKen94/routing-controllers/blob/main/docs/openapi.md
[extending]: https://github.com/kKen94/routing-controllers/blob/main/docs/extending.md
[decorators]: https://github.com/kKen94/routing-controllers/blob/main/docs/decorators.md
[recipes]: https://github.com/kKen94/routing-controllers/blob/main/docs/recipes.md
