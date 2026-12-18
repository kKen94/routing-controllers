import type { NextFunction, Request, Response } from 'express';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { UseAfter } from '../../src/decorators/use-after.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import type { ExpressMiddlewareInterface } from '../../src/express/interfaces/express-middleware.interface';
import { NotAcceptableError } from '../../src/http-error/not-acceptable-error';
import { createExpressServer } from '../../src/express';
import { serve } from '../utilities/listen';

describe('express middlewares', () => {
  let useBefore: boolean | undefined;
  let useAfter: boolean | undefined;
  let useCustom: boolean | undefined;
  let useGlobalBefore: boolean | undefined;
  let useGlobalAfter: boolean | undefined;
  let useCallOrder: string | undefined;
  let useGlobalCallOrder: string | undefined;

  @Middleware({ type: 'before' })
  class TestGlobalBeforeMidleware implements ExpressMiddlewareInterface {
    use(request: Request, response: Response, next: NextFunction): void {
      useGlobalBefore = true;
      useGlobalCallOrder = 'setFromGlobalBefore';
      next();
    }
  }

  @Middleware({ type: 'after' })
  class TestGlobalAfterMidleware implements ExpressMiddlewareInterface {
    use(request: Request, response: Response, next: NextFunction): void {
      useGlobalAfter = true;
      useGlobalCallOrder = 'setFromGlobalAfter';
      next();
    }
  }

  class TestLoggerMiddleware implements ExpressMiddlewareInterface {
    use(request: Request, response: Response, next: NextFunction): void {
      useCustom = true;
      next();
    }
  }

  class TestCustomMiddlewareWhichThrows implements ExpressMiddlewareInterface {
    use(): void {
      throw new NotAcceptableError('TestCustomMiddlewareWhichThrows');
    }
  }

  function markBefore(request: Request, response: Response, next: NextFunction): void {
    useBefore = true;
    useCallOrder = 'setFromUseBefore';
    next();
  }

  function markAfter(request: Request, response: Response, next: NextFunction): void {
    useAfter = true;
    useCallOrder = 'setFromUseAfter';
    next();
  }

  @Controller()
  class ExpressMiddlewareController {
    @Get('/blogs')
    blogs(): string {
      useGlobalCallOrder = 'setFromController';
      return '1234';
    }

    @Get('/questions')
    @UseBefore(TestLoggerMiddleware)
    questions(): string {
      return '1234';
    }

    @Get('/users')
    @UseBefore(markBefore)
    users(): string {
      useCallOrder = 'setFromController';
      return '1234';
    }

    @Get('/photos')
    @UseAfter(markAfter)
    photos(): string {
      useCallOrder = 'setFromController';
      return '1234';
    }

    @Get('/posts')
    @UseBefore(markBefore)
    @UseAfter(markAfter)
    posts(): string {
      useCallOrder = 'setFromController';
      return '1234';
    }

    @Get('/customMiddlewareWichThrows')
    @UseBefore(TestCustomMiddlewareWhichThrows)
    customMiddlewareWichThrows(): string {
      return '1234';
    }
  }

  const server = serve(() =>
    createExpressServer({
      controllers: [ExpressMiddlewareController],
      middlewares: [TestGlobalBeforeMidleware, TestGlobalAfterMidleware],
    }),
  );

  beforeEach(() => {
    useBefore = false;
    useAfter = undefined;
    useCustom = undefined;
    useGlobalBefore = undefined;
    useGlobalAfter = undefined;
    useCallOrder = undefined;
    useGlobalCallOrder = undefined;
  });

  it('should call a global middlewares', async () => {
    const response = await fetch(`${server.url}/blogs`);
    expect(useGlobalBefore).toBe(true);
    expect(useGlobalAfter).toBe(true);
    expect(useGlobalCallOrder).toBe('setFromGlobalAfter');
    expect(response.status).toBe(200);
  });

  it('should use a custom middleware when @UseBefore or @UseAfter is used', async () => {
    const response = await fetch(`${server.url}/questions`);
    expect(useCustom).toBe(true);
    expect(response.status).toBe(200);
  });

  it('should call middleware and call it before controller action when @UseBefore is used', async () => {
    const response = await fetch(`${server.url}/users`);
    expect(useBefore).toBe(true);
    expect(useCallOrder).toBe('setFromController');
    expect(response.status).toBe(200);
  });

  it('should call middleware and call it after controller action when @UseAfter is used', async () => {
    const response = await fetch(`${server.url}/photos`);
    expect(useAfter).toBe(true);
    expect(useCallOrder).toBe('setFromUseAfter');
    expect(response.status).toBe(200);
  });

  it('should call before middleware and call after middleware when @UseAfter and @UseAfter are used', async () => {
    const response = await fetch(`${server.url}/posts`);
    expect(useBefore).toBe(true);
    expect(useAfter).toBe(true);
    expect(useCallOrder).toBe('setFromUseAfter');
    expect(response.status).toBe(200);
  });

  it('should handle errors in custom middlewares', async () => {
    expect((await fetch(`${server.url}/customMiddlewareWichThrows`)).status).toBe(406);
  });
});
