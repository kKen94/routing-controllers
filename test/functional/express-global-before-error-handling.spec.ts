import express from 'express';
import { Server as HttpServer } from 'http';
import HttpStatusCodes from 'http-status-codes';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { ExpressErrorMiddlewareInterface } from '../../src/express/interfaces/express-error-middleware.interface';
import { ExpressMiddlewareInterface } from '../../src/express/interfaces/express-middleware.interface';
import { createExpressServer } from '../../src/index';
import { axios } from '../utilities/axios';
import DoneCallback = jest.DoneCallback;

describe(``, () => {
  let expressServer: HttpServer;

  describe('custom express global before middleware error handling', () => {
    let errorHandlerCalled: boolean;
    let errorHandlerName: string;
    class CustomError extends Error {
      name = 'CustomError';
      message = 'custom error message!';
    }

    beforeEach(() => {
      errorHandlerCalled = undefined;
      errorHandlerName = undefined;
    });

    beforeAll((done: DoneCallback) => {
      @Middleware({ type: 'before' })
      class GlobalBeforeMiddleware implements ExpressMiddlewareInterface {
        use(request: express.Request, response: express.Response, next: express.NextFunction): any {
          throw new CustomError();
        }
      }

      @Middleware({ type: 'after' })
      class CustomErrorHandler implements ExpressErrorMiddlewareInterface {
        error(error: any, req: any, res: any, next: any): void {
          errorHandlerCalled = true;
          errorHandlerName = error.name;
          res.status(error.httpCode || 500).send(error.message);
        }
      }

      @JsonController()
      class ExpressErrorHandlerController {
        @Get('/answers')
        answers(): any {
          return {
            id: 1,
            title: 'My answer',
          };
        }
      }

      expressServer = createExpressServer().listen(3001, done);
    });

    afterAll((done: DoneCallback) => {
      expressServer.close(done);
    });

    it('should call global error handler middleware with CustomError', async () => {
      expect.assertions(3);
      try {
        await axios.get('/answers');
      } catch (error) {
        expect(errorHandlerCalled).toBeTruthy();
        expect(errorHandlerName).toEqual('CustomError');
        expect(error.response.status).toEqual(HttpStatusCodes.INTERNAL_SERVER_ERROR);
      }
    });
  });
});
