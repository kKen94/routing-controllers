# Extending the library

How to write a parameter decorator, which most applications need sooner or later, and what the library gives to a driver
for another framework or to a tool that reads what the decorators declare.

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
client sent, not validated, so check what you read from it. The document of [OpenAPI](openapi.md) cannot tell what the
function reads: describe the body with `@OpenAPI({ requestBody })`. Without the option, the function receives no body,
and an action that reads the body in no other way leaves it unparsed.

## The action of a request

The checkers, the interceptors, the container, the custom parameter decorators and the error hooks receive the `Action`
of the request: its `request` and `response`, its `context` on Koa, and `next`. Its type parameters give the types of
these objects, `Action<Req = unknown, Res = unknown, Ctx = unknown>`. The library serves either framework, so the
actions it hands out are plain `Action`s, whose objects are `unknown`: the code that reads them casts them to the types
of its framework, as `action.request as Request` with the `Request` of Express. Code that knows its framework, such as a
driver, types them with the type arguments, as `Action<Request, Response>`.

## Drivers

A driver connects the library to a framework, and the root entry exports what it is built from. `ExpressDriver` and
`KoaDriver` extend `BaseDriver`, and so does a driver of your own, which implements its abstract methods:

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
the format of the response, `jsonText` gives the JSON of one of its values, and `errorResponse` builds the response of
an error with the `errorFormatter`.

`authorize(action, options)` runs the `authorizationChecker`. **A driver awaits it before it runs an action:** without
that call, the actions with `@Authorized()` answer anyone. A driver can have an `authorizationChecker` and a
`currentUserChecker` of its own, for the servers whose options have none.

A plain `JSON.stringify()` throws a `TypeError` for a `bigint`. `transformResult` writes those of a result as the text
of their digits, unless class-transformer is off. The body that `errorResponse` gives may still hold one, from the
`toJSON()` of an error class or from the `errorFormatter`: write it with a replacer, such as
`(_key, value) => (typeof value === 'bigint' ? String(value) : value)`.

The public hooks have defaults: `findParamProblem(param)` refuses at startup a parameter that the driver cannot read,
`isBodyUnread(action)` tells that no parser read the body of a request, which a JSON action that parses the body, or any
action that also has `@RawBody()`, then answers with a 415, and `registerErrorHandler()` registers what runs after every
route, such as a default error handler. A driver gives the errors of the steps that check a request before its action,
such as its middlewares and the authorization check, to `markRequestError(error)`: the default error handler then
answers the 4xx `status` that such an error carries, as the 401 of express-jwt, where an error of the action with one,
which may describe a request that the action sent to another server, gets a 500.

## Metadata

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
