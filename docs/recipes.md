# Recipes

Answers to the questions that come up most, each with a complete example. They use what the other guides describe:
[parameters](parameters.md), [responses](responses.md), [middlewares](middlewares-and-interceptors.md) and
[OpenAPI](openapi.md). The examples are for Express: where Koa needs something else, the text says it.

## How do I load all the controllers of a folder?

```typescript
import { readdir } from 'node:fs/promises';
import type { AnyClass } from '@kken94/routing-controllers';

export async function loadClasses(folder: URL, ending: string): Promise<AnyClass[]> {
  const files = await readdir(folder, { recursive: true });
  const modules = await Promise.all(
    files
      .filter(file => file.endsWith(ending))
      .sort()
      .map(file => import(new URL(file, folder).href) as Promise<Record<string, AnyClass>>),
  );
  return modules.flatMap(module => Object.values(module).filter(value => typeof value === 'function'));
}

// In the entry file: controllers: await loadClasses(new URL('./controllers/', import.meta.url), '.controller.js')
```

The options take classes, not the glob strings of routing-controllers 0.11. The files are read in the order of their
names, which is the order of the routes: put `/users/me` before `/users/:id` with it. A file that also exports a class
that is no controller stops the server, with an error that names the class.

## How do I validate a route parameter, such as a UUID?

```typescript
import { IsUUID } from '@kken94/class-validator';
import { Get, JsonController, Params } from '@kken94/routing-controllers';

export class FilePath {
  @IsUUID()
  id!: string;
}

@JsonController('/files')
export class FileController {
  @Get('/:id')
  getOne(@Params() { id }: FilePath) {
    return { id }; // GET /files/7 is a 400: id must be a UUID
  }
}
```

`@Param()` converts one value to a string, a number and the like. `@Params()` takes a class, whose rules read all the
parameters of the route.

## How do I send a file to download?

```typescript
import { open } from 'node:fs/promises';
import type { Response } from 'express';
import { Get, JsonController, NotFoundError, Param, Res } from '@kken94/routing-controllers';

const REPORTS = new URL('file:///srv/reports/');

@JsonController('/reports')
export class ReportFileController {
  @Get('/:year')
  async download(@Param('year') year: number, @Res() response: Response) {
    const file = await open(new URL(`${year}.csv`, REPORTS)).catch(() => {
      throw new NotFoundError('There is no such report.');
    });
    response.attachment(`report ${year}.csv`); // its name for the browser, and its type
    return file.createReadStream();
  }
}
```

The file goes out while it is read, and is closed when the client leaves. The path holds a number: never build one from
a text of the request, which may have `../` in it. On Koa, call `context.attachment()` on the `@Ctx()`.

## How do I run code after the response was sent?

```typescript
import type { Response } from 'express';
import { Body, createParamDecorator, JsonController, Post } from '@kken94/routing-controllers';

type RunLater = (task: () => Promise<void>) => void;

const AfterResponse = createParamDecorator({
  value: (action): RunLater => {
    const response = action.response as Response; // on Koa: action.context.res
    return task =>
      response.once('finish', () => {
        if (response.statusCode < 400) task().catch((error: Error) => logger.error(error.message));
      });
  },
});

@JsonController('/customers')
export class CustomerController {
  @Post('/')
  create(@Body() customer: NewCustomer, @AfterResponse later: RunLater) {
    later(() => sendWelcome(customer.email));
    return { created: customer.email };
  }
}
```

The client does not wait for the mail, and does not learn that it failed: catch and log its errors, as above. A process
that stops loses the work, so give what must not be lost to a queue.

## How do I check the signature of a webhook?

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
  type!: string;

  @IsInt()
  orderId!: number;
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

The signature covers the bytes that the sender wrote, so a body that was parsed and written again does not match.
`timingSafeEqual` takes the same time for every wrong signature. [The raw body](parameters.md#the-raw-body) has the
limits, the forms, and the same check in a middleware.

## How do I write a request id in every log line?

```typescript
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { Middleware } from '@kken94/routing-controllers';

const requestIds = new AsyncLocalStorage<string>();

@Middleware({ type: 'before', priority: 100 })
export class RequestId {
  use(request: Request, response: Response, next: NextFunction): void {
    const id = randomUUID();
    response.set('X-Request-Id', id);
    requestIds.run(id, next); // on Koa: return requestIds.run(id, next)
  }
}

export function log(message: string): void {
  logger.info(`[${requestIds.getStore() ?? 'no request'}] ${message}`);
}
```

Everything that runs for the request finds its id: the other middlewares, the actions, the services that they call and
the `errorFormatter`. The priority puts this middleware first, and errors carry the header too.

## How do I describe a page of any class in the OpenAPI document?

```typescript
import { Type } from '@kken94/class-transformer';
import { IsInt, IsString, ValidateNested } from '@kken94/class-validator';
import { type AnyClass, Get, JsonController } from '@kken94/routing-controllers';
import { ResponseSchema } from '@kken94/routing-controllers/openapi';

function PageOf<T>(Item: AnyClass<T>) {
  class Page {
    @ValidateNested({ each: true })
    @Type(() => Item)
    items!: T[];

    @IsInt()
    total!: number;
  }
  return Page;
}

export class Book {
  @IsString()
  title!: string;
}

export class BookPage extends PageOf(Book) {}

@JsonController('/books')
export class BookController {
  @Get('/')
  @ResponseSchema(BookPage)
  list(): BookPage {
    return { items: [{ title: 'Emma' }], total: 1 };
  }
}
```

TypeScript removes the type arguments of a generic class, so a `Page<Book>` cannot say what it holds. A function that
takes the class can, and the subclass gives the schema its name, `BookPage`.

## How do I show the document in Swagger UI?

```typescript
import { createExpressServer } from '@kken94/routing-controllers/express';
import { routingControllersToSpec } from '@kken94/routing-controllers/openapi';

const options = { controllers: [UserController] };
const document = routingControllersToSpec(options, { document: { info: { title: 'Shop', version: '1.0.0' } } });

export const app = createExpressServer(options);
app.get('/openapi.json', (_request, response) => {
  response.json(document);
});
```

Give the address `/openapi.json` to Swagger UI, version 5 or later, to Scalar or to Redoc: they read OpenAPI 3.1. For an
older tool, [convert the document](openapi.md#converting-to-openapi-30) first.

## How do I test a controller?

```typescript
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { RoutingControllersOptions } from '@kken94/routing-controllers';
import { createExpressServer } from '@kken94/routing-controllers/express';

/** Starts a server on a free port. */
export async function startServer(options: RoutingControllersOptions) {
  const server = createExpressServer(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
}

// In a test of any framework:
//   const { url, close } = await startServer({ controllers: [UserController] });
//   const response = await fetch(`${url}/users/ada`); // response.status is 400
//   close();
```

A request through the server also checks the route, the conversions, the rules and the format of the answer. For a test
of the method alone, call it: `new UserController().getOne(1)`. Give the server fakes of your services with a
[container](containers.md).
