import { IsInt } from '@kken94/class-validator';
import { BaseDriver, Body, createServer, Get, HttpError, JsonController } from '../../src';
import type { Action, ActionMetadata } from '../../src';

// What docs/extending.md says of a driver for another framework: which of the values it receives may hold a bigint.

class Order {
  @IsInt()
  quantity!: number;
}

class OrderError extends HttpError {
  constructor() {
    super(409, 'The order was changed.');
  }

  toJSON(): object {
    return { orderId: 5n };
  }
}

@JsonController('/orders')
class OrderController {
  @Get('/result')
  result(): object {
    return { orderId: 5n };
  }

  @Get('/error')
  error(): object {
    throw new OrderError();
  }

  @Get('/invalid')
  invalid(@Body() order: Order): object {
    return order;
  }
}

/** A driver that keeps the routes in a map, and gives back what it would write. */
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
    this.app.set(String(action.fullRouteWithPrefix(this.routePrefix)), execute);
  }

  registerRoutes(): void {
    // The map holds the routes already.
  }

  getParamFromRequest(action: Action): unknown {
    return action.request;
  }

  handleSuccess(result: unknown, action: ActionMetadata, options: Action): unknown {
    return this.transformResult(result, action, options);
  }

  handleError(error: unknown, action: ActionMetadata | undefined, options: Action): unknown {
    return this.errorResponse(error, action, options).body;
  }
}

describe('a driver for another framework', () => {
  const routes = createServer(new MemoryDriver(), { controllers: [OrderController] });
  const run = (route: string, request?: unknown): Promise<unknown> => routes.get(route)!({ request, response: {} });

  it('receives the bigints of a result as text from transformResult', async () => {
    expect(await run('/orders/result')).toEqual({ orderId: '5' });
  });

  it('receives a bigint in the body of an error as the error gives it', async () => {
    const body = await run('/orders/error');
    expect(body).toEqual({ orderId: 5n });
    expect(() => JSON.stringify(body)).toThrow(TypeError);
  });

  it('receives a bigint that failed a validation as text', async () => {
    expect(await run('/orders/invalid', { quantity: 5n })).toMatchObject({ errors: [{ value: '5' }] });
  });
});
