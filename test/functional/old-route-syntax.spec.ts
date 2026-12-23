import { Get, JsonController } from '../../src';
import { drivers } from '../utilities/drivers';

// The syntax of path-to-regexp 6, which routes had in routing-controllers 0.11, stops the server with an error that
// names the action, where that of the router has the route alone.

describe.each(drivers)('a route in the syntax of 0.11 on %s', (_driver, create) => {
  it.each([
    ['/:id?', 'Unexpected ?'],
    ['/files/*', 'Missing parameter name'],
    ['/:id(\\d+)', 'Unexpected ('],
  ])('stops the server for %s, naming the action and the new syntax', (route, cause) => {
    @JsonController('/orders')
    class OrderController {
      @Get(route)
      get(): object {
        return {};
      }
    }

    const start = (): unknown => create({ routePrefix: '/api', controllers: [OrderController] });
    expect(start).toThrow(TypeError);
    expect(start).toThrow(
      expect.objectContaining({
        message:
          `The route '/api/orders${route}' of OrderController.get is not in the syntax of path-to-regexp 8, which ` +
          "Express 5 and @koa/router read: write an optional part as '{/:id}', a wildcard as '/*path', and a pattern, " +
          "such as '/:id(\\d+)', as a regular expression route.",
        cause: expect.objectContaining({ message: expect.stringContaining(cause) }),
      }),
    );
  });
});
