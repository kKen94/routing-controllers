import type { NextFunction, Request, Response } from 'express';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import type { ExpressMiddlewareInterface } from '../../src/express/interfaces/express-middleware.interface';
import { createExpressServer } from '../../src/express';
import { serve } from '../utilities/listen';

@Controller()
class ExpressMiddlewareController {
  @Get('/test')
  test(): string {
    return 'OK';
  }
}

describe('middlewares order', () => {
  let middlewaresOrder: number[];

  beforeEach(() => {
    middlewaresOrder = [];
  });

  describe('loaded direct from array', () => {
    @Middleware({ type: 'after' })
    class ThirdAfterMiddleware implements ExpressMiddlewareInterface {
      use(request: Request, response: Response, next: NextFunction): void {
        middlewaresOrder.push(3);
        next();
      }
    }

    @Middleware({ type: 'after' })
    class FirstAfterMiddleware implements ExpressMiddlewareInterface {
      use(request: Request, response: Response, next: NextFunction): void {
        middlewaresOrder.push(1);
        next();
      }
    }

    @Middleware({ type: 'after' })
    class SecondAfterMiddleware implements ExpressMiddlewareInterface {
      use(request: Request, response: Response, next: NextFunction): void {
        middlewaresOrder.push(2);
        next();
      }
    }

    const server = serve(() =>
      createExpressServer({
        controllers: [ExpressMiddlewareController],
        middlewares: [FirstAfterMiddleware, SecondAfterMiddleware, ThirdAfterMiddleware],
      }),
    );

    it('should call middlewares in order defined by items order', async () => {
      const response = await fetch(`${server.url}/test`);
      expect(response.status).toBe(200);
      expect(middlewaresOrder).toEqual([1, 2, 3]);
    });
  });

  describe('specified by priority option', () => {
    @Middleware({ type: 'after', priority: 0 })
    class ThirdAfterMiddleware implements ExpressMiddlewareInterface {
      use(request: Request, response: Response, next: NextFunction): void {
        middlewaresOrder.push(3);
        next();
      }
    }

    @Middleware({ type: 'after', priority: 8 })
    class FirstAfterMiddleware implements ExpressMiddlewareInterface {
      use(request: Request, response: Response, next: NextFunction): void {
        middlewaresOrder.push(1);
        next();
      }
    }

    @Middleware({ type: 'after', priority: 4 })
    class SecondAfterMiddleware implements ExpressMiddlewareInterface {
      use(request: Request, response: Response, next: NextFunction): void {
        middlewaresOrder.push(2);
        next();
      }
    }

    const server = serve(() =>
      createExpressServer({
        controllers: [ExpressMiddlewareController],
        middlewares: [SecondAfterMiddleware, ThirdAfterMiddleware, FirstAfterMiddleware],
      }),
    );

    it('should call middlewares in order defined by priority parameter of decorator', async () => {
      const response = await fetch(`${server.url}/test`);
      expect(response.status).toBe(200);
      expect(middlewaresOrder).toEqual([1, 2, 3]);
    });
  });
});
