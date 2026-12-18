import type { NextFunction, Request, Response } from 'express';
import { BodyParam } from '../../src/decorators/body-param.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { UseAfter } from '../../src/decorators/use-after.decorator';
import type { ExpressErrorMiddlewareInterface } from '../../src/express/interfaces/express-error-middleware.interface';
import { HttpError } from '../../src/http-error/http-error';
import { NotFoundError } from '../../src/http-error/not-found-error';
import { UnprocessableEntityError } from '../../src/http-error/unprocessable-entity-error';
import { createExpressServer } from '../../src/express';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';

describe('express error handling', () => {
  let errorHandlerCalled: boolean | undefined;
  let errorHandledSpecifically: boolean | undefined;

  @Middleware({ type: 'after' })
  class AllErrorsHandler implements ExpressErrorMiddlewareInterface {
    error(error: HttpError, request: Request, response: Response, next: NextFunction): void {
      errorHandlerCalled = true;
      // ERROR HANDLED GLOBALLY
      next(error);
    }
  }

  class SpecificErrorHandler implements ExpressErrorMiddlewareInterface {
    error(error: HttpError, request: Request, response: Response, next: NextFunction): void {
      errorHandledSpecifically = true;
      // ERROR HANDLED SPECIFICALLY
      next(error);
    }
  }

  class SoftErrorHandler implements ExpressErrorMiddlewareInterface {
    error(error: HttpError, request: Request, response: Response): void {
      // The error is answered here, before the default error handler: nothing goes on to the other handlers.
      response.status(200).json({ files: [] });
    }
  }

  class ToJsonError extends HttpError {
    public publicData: string;
    public secretData: string;

    constructor(httpCode: number, publicMsg?: string, privateMsg?: string) {
      super(httpCode);
      // The pattern of earlier versions, which user code may still have: it keeps working.
      Object.setPrototypeOf(this, ToJsonError.prototype);
      this.publicData = publicMsg || 'public';
      this.secretData = privateMsg || 'secret';
    }

    toJSON(): unknown {
      return {
        status: this.httpCode,
        publicData: `${this.publicData} (${this.httpCode})`,
      };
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

    @Get('/posts')
    posts(): never {
      throw new Error('System error, cannot retrieve posts');
    }

    @Get('/videos')
    videos(): never {
      throw new NotFoundError('Videos were not found.');
    }

    @Get('/questions')
    @UseAfter(SpecificErrorHandler)
    questions(): never {
      throw new Error('Something is wrong... Cannot load questions');
    }

    @Get('/files')
    @UseAfter(SoftErrorHandler)
    files(): never {
      throw new Error('Something is wrong... Cannot load files');
    }

    @Get('/photos')
    photos(): string {
      return '1234';
    }

    @Get('/stories')
    stories(): never {
      throw new ToJsonError(503, 'sorry, try it again later', 'impatient user');
    }

    @Post('/videos')
    createVideo(@BodyParam('meta') meta: string): never {
      throw new UnprocessableEntityError(`Meta is an array of strings, not ${typeof meta}.`);
    }
  }

  const server = serve(() =>
    createExpressServer({ controllers: [ExpressErrorHandlerController], middlewares: [AllErrorsHandler] }),
  );

  beforeEach(() => {
    errorHandlerCalled = undefined;
    errorHandledSpecifically = undefined;
  });

  it('should not call global error handler middleware if there was no errors', async () => {
    const response = await fetch(`${server.url}/blogs`);
    expect(errorHandlerCalled).toBeUndefined();
    expect(response.status).toBe(200);
  });

  it('should call global error handler middleware', async () => {
    const response = await fetch(`${server.url}/posts`);
    expect(errorHandlerCalled).toBe(true);
    expect(errorHandledSpecifically).toBeUndefined();
    expect(response.status).toBe(500);
  });

  it('should call global error handler middleware for an HttpError', async () => {
    const response = await fetch(`${server.url}/videos`);
    expect(errorHandlerCalled).toBe(true);
    expect(errorHandledSpecifically).toBeUndefined();
    expect(response.status).toBe(404);
  });

  it('should call error handler middleware if used', async () => {
    const response = await fetch(`${server.url}/questions`);
    expect(errorHandlerCalled).toBe(true);
    expect(errorHandledSpecifically).toBe(true);
    expect(response.status).toBe(500);
  });

  it('lets an error middleware of the action answer the error, before the default error handler', async () => {
    const response = await fetch(`${server.url}/files`);
    expect(errorHandlerCalled).toBeUndefined();
    expect(errorHandledSpecifically).toBeUndefined();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ files: [] });
  });

  it('should process JsonErrors by their toJSON method if it exists', async () => {
    const response = await fetch(`${server.url}/stories`);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 503, publicData: 'sorry, try it again later (503)' });
  });

  it('should call global error handler middleware for validation params', async () => {
    const response = await fetch(`${server.url}/videos`, jsonRequest({ meta: 'new' }));
    expect(errorHandlerCalled).toBe(true);
    expect(response.status).toBe(422);
    expect(await response.json()).toHaveProperty('detail', 'Meta is an array of strings, not string.');
  });
});
