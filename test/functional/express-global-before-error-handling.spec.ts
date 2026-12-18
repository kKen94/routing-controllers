import type { Request, Response } from 'express';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import type { ExpressErrorMiddlewareInterface } from '../../src/express/interfaces/express-error-middleware.interface';
import type { ExpressMiddlewareInterface } from '../../src/express/interfaces/express-middleware.interface';
import { createExpressServer } from '../../src/express';
import { serve } from '../utilities/listen';

describe('custom express global before middleware error handling', () => {
  let errorHandlerCalled: boolean | undefined;
  let errorHandlerName: string | undefined;

  class CustomError extends Error {
    override name = 'CustomError';
    override message = 'custom error message!';
  }

  @Middleware({ type: 'before' })
  class GlobalBeforeMiddleware implements ExpressMiddlewareInterface {
    use(): void {
      throw new CustomError();
    }
  }

  @Middleware({ type: 'after' })
  class CustomErrorHandler implements ExpressErrorMiddlewareInterface {
    error(error: any, request: Request, response: Response): void {
      errorHandlerCalled = true;
      errorHandlerName = error.name;
      response.status(error.httpCode || 500).send(error.message);
    }
  }

  @JsonController()
  class ExpressErrorHandlerController {
    @Get('/answers')
    answers(): unknown {
      return {
        id: 1,
        title: 'My answer',
      };
    }
  }

  const server = serve(() =>
    createExpressServer({
      controllers: [ExpressErrorHandlerController],
      middlewares: [GlobalBeforeMiddleware, CustomErrorHandler],
    }),
  );

  beforeEach(() => {
    errorHandlerCalled = undefined;
    errorHandlerName = undefined;
  });

  it('should call global error handler middleware with CustomError', async () => {
    const response = await fetch(`${server.url}/answers`);
    expect(errorHandlerCalled).toBe(true);
    expect(errorHandlerName).toBe('CustomError');
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('custom error message!');
  });
});
