# Service containers

How to give your controllers, middlewares and interceptors their dependencies, with a container such as TypeDI or a
function of yours, once for the server or anew for each request.

Controllers, middlewares and interceptors are created once, with `new` and no arguments. A container can create them
instead, to inject their dependencies:

<!-- not compiled: TypeDI stands for any container here, and this repository does not install it -->

```typescript
import { useContainer } from '@kken94/routing-controllers';
import { Container } from 'typedi';

useContainer(Container);
```

Without a library, a function is enough. The controllers of the options may take arguments in their constructor when the
container makes them:

```typescript
import { type ClassConstructor, Get, JsonController, Param, useContainer } from '@kken94/routing-controllers';
import { createExpressServer } from '@kken94/routing-controllers/express';

class Greeter {
  greet(name: string): string {
    return `Hello, ${name}`;
  }
}

@JsonController('/greetings')
class GreetingController {
  constructor(private readonly greeter: Greeter) {}

  @Get('/:name')
  greet(@Param('name') name: string) {
    return { text: this.greeter.greet(name) };
  }
}

const instances = new Map<unknown, unknown>([[GreetingController, new GreetingController(new Greeter())]]);
useContainer({ get: <T>(cls: ClassConstructor<T>) => instances.get(cls) as T | undefined });

const app = createExpressServer({ controllers: [GreetingController] });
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

`useContainer(undefined)` goes back to the default. The container is one for the process: the servers that you create in
it share it, as [Metadata](extending.md#metadata) says.
