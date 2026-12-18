import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Interceptor } from '../../src/decorators/interceptor.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { getMetadataArgsStorage } from '../../src/index';
import type { Action, AnyClass, InterceptorInterface, InterceptorMetadataArgs } from '../../src/index';
import { createExpressServer } from '../../src/express';
import type { ExpressMiddlewareInterface } from '../../src/express';
import type { KoaMiddlewareInterface } from '../../src/koa';
import { defaultFakeService } from '../fakes/global-options/fake-service';
import { PostController } from '../fakes/global-options/first-controllers/post/post-controller';
import { AnswerController } from '../fakes/global-options/first-controllers/question/answer-controller';
import { QuestionController } from '../fakes/global-options/first-controllers/question/question-controller';
import { PhotoController } from '../fakes/global-options/second-controllers/photo-controller';
import { VideoController } from '../fakes/global-options/second-controllers/video-controller';
import { PostMiddleware } from '../fakes/global-options/express-middlewares/post/post-middleware';
import { QuestionErrorHandler } from '../fakes/global-options/express-middlewares/question/question-error-handler';
import { QuestionMiddleware } from '../fakes/global-options/express-middlewares/question/question-middleware';
// Imported so that their metadata is in the storage: the test shows that the lists alone decide what is registered.
import { FileMiddleware } from '../fakes/global-options/koa-middlewares/file-middleware';
import { VideoMiddleware } from '../fakes/global-options/koa-middlewares/video-middleware';
import { drivers } from '../utilities/drivers';
import { Listening, listen } from '../utilities/listen';

// Controllers, middlewares and interceptors are given only as lists of classes, registered in the order of each list
// (#775). The metadata of the classes below stays in the storage, which is never reset here:
// only the lists decide what a server registers.

@Controller()
class PublicationController {
  @Get('/publications')
  publications(): string {
    return 'publications';
  }

  @Get('/articles')
  articles(): string {
    throw new Error('Cannot load articles');
  }
}

describe('classes imported from their modules', () => {
  let server: Listening | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  beforeEach(() => defaultFakeService.reset());

  it('registers the listed controllers', async () => {
    server = await listen(
      createExpressServer({
        controllers: [PostController, QuestionController, AnswerController, PhotoController, VideoController],
      }),
    );
    for (const path of ['/posts', '/questions', '/answers']) {
      const response = await fetch(`${server.url}${path}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual([
        { id: 1, title: '#1' },
        { id: 2, title: '#2' },
      ]);
    }
    expect(await (await fetch(`${server.url}/photos`)).text()).toBe('Hello photos');
    expect(await (await fetch(`${server.url}/videos`)).text()).toBe('Hello videos');
  });

  it('registers the listed middlewares, and those only', async () => {
    expect(getMetadataArgsStorage().middlewares.map(middleware => middleware.target)).toEqual(
      expect.arrayContaining([FileMiddleware, VideoMiddleware]),
    );
    server = await listen(
      createExpressServer({
        controllers: [PublicationController],
        middlewares: [PostMiddleware, QuestionMiddleware, QuestionErrorHandler],
      }),
    );

    expect((await fetch(`${server.url}/publications`)).status).toBe(200);
    expect(defaultFakeService.postMiddlewareCalled).toBe(true);
    expect(defaultFakeService.questionMiddlewareCalled).toBe(true);
    expect(defaultFakeService.questionErrorMiddlewareCalled).toBe(false);
    expect(defaultFakeService.fileMiddlewareCalled).toBe(false);
    expect(defaultFakeService.videoMiddlewareCalled).toBe(false);

    defaultFakeService.reset();
    expect((await fetch(`${server.url}/articles`)).status).toBe(500);
    expect(defaultFakeService.questionErrorMiddlewareCalled).toBe(true);
  });
});

describe.each(drivers)('class lists on %s', (_driver, create) => {
  let server: Listening | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it('registers no controller when the list is omitted or empty', async () => {
    // PostController is decorated, but no list names it.
    server = await listen(create({}));
    expect((await fetch(`${server.url}/posts`)).status).toBe(404);
    await server.close();

    server = await listen(create({ controllers: [], middlewares: [], interceptors: [] }));
    expect((await fetch(`${server.url}/posts`)).status).toBe(404);
  });

  it('registers only the listed controllers', async () => {
    server = await listen(create({ controllers: [PostController] }));
    expect((await fetch(`${server.url}/posts`)).status).toBe(200);
    expect((await fetch(`${server.url}/questions`)).status).toBe(404);
  });

  it('registers the controllers in the order of the list', async () => {
    const [first, second] = defineSameRouteControllers();

    server = await listen(create({ controllers: [second, first] }));
    expect(await (await fetch(`${server.url}/same`)).text()).toBe('second');
    await server.close();

    server = await listen(create({ controllers: [first, second] }));
    expect(await (await fetch(`${server.url}/same`)).text()).toBe('first');
  });

  it('runs global middlewares of the same priority in the order of the list', async () => {
    const calls: string[] = [];
    const [one, two] = defineRecordingMiddlewares(calls, _driver);
    const [controller] = defineSameRouteControllers();

    server = await listen(create({ controllers: [controller], middlewares: [two, one] }));
    await fetch(`${server.url}/same`);
    expect(calls).toEqual(['two', 'one']);
  });

  it('skips a global middleware class without a method to run', async () => {
    const calls: string[] = [];
    const [one] = defineRecordingMiddlewares(calls, _driver);
    const [controller] = defineSameRouteControllers();

    @Middleware({ type: 'before' })
    class InertMiddleware {}

    server = await listen(create({ controllers: [controller], middlewares: [InertMiddleware, one] }));
    expect(await (await fetch(`${server.url}/same`)).text()).toBe('first');
    expect(calls).toEqual(['one']);
  });

  it('registers a class listed twice once', async () => {
    const calls: string[] = [];
    const [one] = defineRecordingMiddlewares(calls, _driver);
    const [controller] = defineSameRouteControllers();

    server = await listen(create({ controllers: [controller, controller], middlewares: [one, one] }));
    expect(await (await fetch(`${server.url}/same`)).text()).toBe('first');
    expect(calls).toEqual(['one']);
  });

  it('runs global interceptors of the same priority in the order of the list', async () => {
    const [appendA, appendB] = defineAppendingInterceptors();
    const [controller] = defineSameRouteControllers();

    server = await listen(create({ controllers: [controller], interceptors: [appendA, appendB] }));
    expect(await (await fetch(`${server.url}/same`)).text()).toBe('first-a-b');
    await server.close();

    server = await listen(create({ controllers: [controller], interceptors: [appendB, appendA] }));
    expect(await (await fetch(`${server.url}/same`)).text()).toBe('first-b-a');
  });

  it('runs a global interceptor whose args have no priority, as a decorator of an earlier version pushes them, as 0', async () => {
    const [appendA, appendB] = [appendingClass('a'), appendingClass('b')];
    for (const target of [appendA, appendB]) {
      // The type asks for a priority, which JavaScript code can leave out.
      getMetadataArgsStorage().interceptors.push({ target, global: true } as InterceptorMetadataArgs);
    }
    @Interceptor({ priority: 1 })
    class AppendFirst implements InterceptorInterface {
      intercept(_action: Action, result: string): string {
        return `${result}-1`;
      }
    }
    const [controller] = defineSameRouteControllers();

    server = await listen(create({ controllers: [controller], interceptors: [appendA, appendB, AppendFirst] }));
    expect(await (await fetch(`${server.url}/same`)).text()).toBe('first-1-a-b');
  });

  it.each([
    [
      'a glob pattern',
      { controllers: ['src/controllers/*.ts'] },
      /lists 'src\/controllers\/\*\.ts', which is not a class/,
    ],
    ['a directory', { middlewares: [`${__dirname}/../fakes`] }, /Directories and glob patterns are not loaded/],
    ['an object', { interceptors: [{}] }, /The interceptors option lists object, which is not a class/],
    [
      'a class instead of a list',
      { controllers: PostController },
      /The controllers option must be an array of classes/,
    ],
  ])('stops at startup on %s', (_case, options, message) => {
    expect(() => create(options as never)).toThrow(TypeError);
    expect(() => create(options as never)).toThrow(message);
  });
});

function defineSameRouteControllers(): [AnyClass, AnyClass] {
  @Controller()
  class FirstSameRouteController {
    @Get('/same')
    first(): string {
      return 'first';
    }
  }

  @Controller()
  class SecondSameRouteController {
    @Get('/same')
    second(): string {
      return 'second';
    }
  }

  return [FirstSameRouteController, SecondSameRouteController];
}

function defineRecordingMiddlewares(calls: string[], driver: string): [AnyClass, AnyClass] {
  function recording(name: string): AnyClass {
    if (driver === 'express') {
      @Middleware({ type: 'before' })
      class RecordingExpressMiddleware implements ExpressMiddlewareInterface {
        use(_request: unknown, _response: unknown, next: () => void): void {
          calls.push(name);
          next();
        }
      }
      return RecordingExpressMiddleware;
    }
    @Middleware({ type: 'before' })
    class RecordingKoaMiddleware implements KoaMiddlewareInterface {
      use(_context: unknown, next: () => Promise<unknown>): Promise<unknown> {
        calls.push(name);
        return next();
      }
    }
    return RecordingKoaMiddleware;
  }
  return [recording('one'), recording('two')];
}

/**
 * An interceptor class that appends a suffix to the result, without the decorator that registers it.
 */
function appendingClass(suffix: string): AnyClass {
  return class AppendingInterceptor implements InterceptorInterface {
    intercept(_action: Action, result: string): string {
      return `${result}-${suffix}`;
    }
  };
}

function defineAppendingInterceptors(): [AnyClass, AnyClass] {
  function appending(suffix: string): AnyClass {
    @Interceptor()
    class AppendingInterceptor implements InterceptorInterface {
      intercept(_action: Action, result: string): string {
        return `${result}-${suffix}`;
      }
    }
    return AppendingInterceptor;
  }
  return [appending('a'), appending('b')];
}
