# Authorization

How to restrict actions to the requests with the right user and roles, and how to receive that user. The library does
not read tokens or sessions: two functions of yours do.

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

`userFromToken` is a function of yours, which verifies the token and finds its user. For a JWT, a library such as
[jose](https://github.com/panva/jose) verifies the signature and the expiry. Catch its error for a wrong token, and
return `undefined`: an error that leaves the checker is a 500, unless it has a 4xx status.

The checker receives the action and the roles: those of the controller first, then those of the action, here
`['admin', 'auditor']`. The request of the action is `unknown`, since the library serves either framework: the checker
casts it to the type of its framework, as `action.request as Request` does above
([The action of a request](extending.md#the-action-of-a-request)). Only `true`, or a promise of `true`, lets the request
go on: any other value denies it, such as the user that a checker found and returned by mistake, the string `'false'` or
`1`, so that a checker that returns the wrong thing closes the routes rather than opens them. When it denies a request,
an action without roles answers a 401 (`AuthorizationRequiredError`), with the `WWW-Authenticate` of the
`authorizationChallenge` option, and one with roles a 403 (`AccessDeniedError`). It runs after the body parser and
before the uploads and the `@UseBefore()` middlewares: see
[the order of a request](middlewares-and-interceptors.md#the-order-of-a-request).

## The current user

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

Without `required: true` the action receives `undefined` for a request without a user, and answers it itself.

## Protecting a group of controllers

`@Authorized()` on a base class holds for the actions of the controllers that extend it, unless a nearer class has its
own: see [Inheritance](controllers.md#inheritance), which also gives the group a prefix. The roles of an action add to
those of its class. The checker does not run for the actions without `@Authorized()`, which every request can call.

## The checks in the OpenAPI document

The `authorized` option of [`routingControllersToSpec`](openapi.md#openapi-options) writes the security of the actions
with `@Authorized()` in the document, so that Swagger UI asks for a token. The 401 and the 403 are among the
[error responses](openapi.md#response-schemas) that every operation has.
