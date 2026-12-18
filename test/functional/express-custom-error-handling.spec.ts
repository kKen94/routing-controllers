import type { Request, Response } from 'express';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import type { ExpressErrorMiddlewareInterface } from '../../src/express/interfaces/express-error-middleware.interface';
import { NotFoundError } from '../../src/http-error/not-found-error';
import type { HttpError } from '../../src/index';
import { createExpressServer } from '../../src/express';
import { serve } from '../utilities/listen';

describe('custom express error handling', () => {
  let errorHandlerCalled: boolean;

  @Middleware({ type: 'after' })
  class CustomErrorHandler implements ExpressErrorMiddlewareInterface {
    error(error: HttpError, request: Request, response: Response): void {
      errorHandlerCalled = true;
      response.status(error.httpCode).send(error.message);
    }
  }

  @JsonController()
  class ExpressErrorHandlerController {
    @Get('/blogs')
    blogs(): unknown {
      return {
        id: 1,
        title: 'About me',
      };
    }

    @Get('/videos')
    videos(): never {
      throw new NotFoundError('Videos were not found.');
    }
  }

  const server = serve(() =>
    createExpressServer({
      controllers: [ExpressErrorHandlerController],
      middlewares: [CustomErrorHandler],
      defaultErrorHandler: false,
    }),
  );

  beforeEach(() => {
    errorHandlerCalled = false;
  });

  it('should not call global error handler middleware if there was no errors', async () => {
    const response = await fetch(`${server.url}/blogs`);
    expect(errorHandlerCalled).toBe(false);
    expect(response.status).toBe(200);
  });

  it('should call global error handler middleware', async () => {
    const response = await fetch(`${server.url}/videos`);
    expect(errorHandlerCalled).toBe(true);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('Videos were not found.');
  });
});
