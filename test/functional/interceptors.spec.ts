import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Interceptor } from '../../src/decorators/interceptor.decorator';
import { UseInterceptor } from '../../src/decorators/use-interceptor.decorator';
import { getMetadataArgsStorage } from '../../src/metadata-builder/metadata-args-storage';
import { drivers } from '../utilities/drivers';
import type { Action } from '../../src/interfaces/action.interface';
import type { AnyClass } from '../../src/interfaces/class-constructor.type';
import type { InterceptorInterface } from '../../src/interfaces/interceptor.interface';
import { serve } from '../utilities/listen';
import { later } from '../utilities/requests';

describe.each(drivers)('interceptor on %s', (_driver, create) => {
  @Interceptor()
  class NumbersInterceptor implements InterceptorInterface {
    intercept(action: Action, result: string): string {
      return result.replace(/[0-9]/gi, '');
    }
  }

  class ByeWordInterceptor implements InterceptorInterface {
    intercept(action: Action, result: string): string {
      return result.replace(/bye/gi, 'hello');
    }
  }

  class BadWordsInterceptor implements InterceptorInterface {
    intercept(action: Action, result: string): string {
      return result.replace(/damn/gi, '***');
    }
  }

  class AsyncInterceptor implements InterceptorInterface {
    intercept(action: Action, result: string): Promise<string> {
      return later(result.replace(/hello/gi, 'bye'));
    }
  }

  @Controller()
  @UseInterceptor(ByeWordInterceptor)
  class HandledController {
    @Get('/users')
    @UseInterceptor((action: Action, result: unknown) => {
      return typeof result === 'string' ? result.replace(/hello/gi, 'hello world') : result;
    })
    getUsers(): string {
      return '<html><body>damn hello</body></html>';
    }

    @Get('/posts')
    @UseInterceptor(BadWordsInterceptor)
    posts(): string {
      return '<html><body>this post contains damn bad words</body></html>';
    }

    @Get('/questions')
    questions(): string {
      return '<html><body>bye world</body></html>';
    }

    @Get('/files')
    files(): string {
      return '<html><body>hello1234567890 world</body></html>';
    }

    @Get('/photos')
    @UseInterceptor(AsyncInterceptor)
    photos(): string {
      return '<html><body>hello world</body></html>';
    }
  }

  const server = serve(() => create({ controllers: [HandledController], interceptors: [NumbersInterceptor] }));

  it('custom interceptor function should replace returned content', async () => {
    const response = await fetch(`${server.url}/users`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>damn hello world</body></html>');
  });

  it('custom interceptor class should replace returned content', async () => {
    const response = await fetch(`${server.url}/posts`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>this post contains *** bad words</body></html>');
  });

  it('custom interceptor class used on the whole controller should replace returned content', async () => {
    const response = await fetch(`${server.url}/questions`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>hello world</body></html>');
  });

  it('global interceptor class should replace returned content', async () => {
    const response = await fetch(`${server.url}/files`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>hello world</body></html>');
  });

  it('interceptors should support promises', async () => {
    const response = await fetch(`${server.url}/photos`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>bye world</body></html>');
  });
});

describe.each(drivers)('the order of the interceptors on %s', (_driver, create) => {
  const order: string[] = [];

  beforeEach(() => {
    order.length = 0;
  });

  /** An interceptor function that records its name, and leaves the result as it is. */
  function recorder(name: string) {
    return (_action: Action, result: unknown): unknown => {
      order.push(name);
      return result;
    };
  }

  /** A class that records its name, with the options of its @Interceptor(). */
  function recorderClass(name: string, options?: { priority?: number }): AnyClass {
    @Interceptor(options)
    class RecordingInterceptor implements InterceptorInterface {
      intercept(action: Action, result: unknown): unknown {
        return recorder(name)(action, result);
      }
    }
    return RecordingInterceptor;
  }

  const Ranked = recorderClass('ranked 5', { priority: 5 });

  @Controller('/order')
  @UseInterceptor(recorder('controller'), recorder('controller, second'))
  class OrderedController {
    @Get('/one')
    @UseInterceptor(recorder('action'), recorder('action, second'))
    one(): string {
      return 'one';
    }

    @Get('/two')
    @UseInterceptor(recorder('action 10'), recorder('action 10, second'), { priority: 10 })
    @UseInterceptor(recorder('action -5'), { priority: -5 })
    two(): string {
      return 'two';
    }

    @Get('/stacked')
    @UseInterceptor(recorder('upper'))
    @UseInterceptor(recorder('lower'))
    stacked(): string {
      return 'stacked';
    }

    @Get('/declared')
    @UseInterceptor(Ranked)
    declared(): string {
      return 'the priority of the class';
    }

    @Get('/given')
    @UseInterceptor(Ranked, { priority: 0 })
    given(): string {
      return 'the priority of the use';
    }

    @Get('/no-priority')
    @UseInterceptor(Ranked, {})
    noPriority(): string {
      return 'options without a priority';
    }
  }

  // The order of the table of the README.
  @Controller('/table')
  @UseInterceptor(recorder('controller 10'), { priority: 10 })
  @UseInterceptor(recorder('controller 0'))
  class TableController {
    @Get('/')
    @UseInterceptor(recorder('action 0'))
    list(): string {
      return 'list';
    }
  }

  @UseInterceptor(recorder('base 20'), { priority: 20 })
  abstract class RankedBase {
    @Get('/')
    list(): string {
      return 'list';
    }
  }

  @Controller('/inherited')
  class InheritingController extends RankedBase {}

  @Controller('/replaced')
  @UseInterceptor(recorder('subclass'))
  class ReplacingController extends RankedBase {}

  const interceptors = [
    recorderClass('global -100', { priority: -100 }),
    recorderClass('global'),
    recorderClass('global 10', { priority: 10 }),
    recorderClass('global, second'),
  ];
  const server = serve(() =>
    create({
      controllers: [OrderedController, TableController, InheritingController, ReplacingController],
      interceptors,
    }),
  );

  async function orderOf(path: string): Promise<string[]> {
    expect((await fetch(`${server.url}${path}`)).status).toBe(200);
    return [...order];
  }

  const ofTheController = ['controller', 'controller, second'];

  it('is that of the global ones, of the controller and of the action, each as listed, for equal priorities', async () => {
    expect(await orderOf('/order/one')).toEqual([
      'global 10',
      'global',
      'global, second',
      ...ofTheController,
      'action',
      'action, second',
      'global -100',
    ]);
  });

  it('is that of the table of the README', async () => {
    const calls = await orderOf('/table');
    expect(calls.filter(name => !['global 10', 'global, second'].includes(name))).toEqual([
      'controller 10',
      'global',
      'controller 0',
      'action 0',
      'global -100',
    ]);
  });

  it('is from the lower to the upper of two @UseInterceptor() of equal priority', async () => {
    expect((await orderOf('/order/stacked')).slice(-3)).toEqual(['lower', 'upper', 'global -100']);
  });

  it('goes by descending priority over all of them, by the options of each @UseInterceptor()', async () => {
    expect(await orderOf('/order/two')).toEqual([
      'global 10',
      'action 10',
      'action 10, second',
      'global',
      'global, second',
      ...ofTheController,
      'action -5',
      'global -100',
    ]);
  });

  it('counts the priority of the @Interceptor() of a class that @UseInterceptor() attaches without one', async () => {
    const byItsClass = ['global 10', 'ranked 5', 'global', 'global, second', ...ofTheController, 'global -100'];

    expect(await orderOf('/order/declared')).toEqual(byItsClass);
    order.length = 0;
    expect(await orderOf('/order/no-priority')).toEqual(byItsClass);
  });

  it('counts the priority of the use in place of that of the class, 0 included', async () => {
    expect(await orderOf('/order/given')).toEqual([
      'global 10',
      'global',
      'global, second',
      ...ofTheController,
      'ranked 5',
      'global -100',
    ]);
  });

  it('counts the interceptors of the nearest class that has them, with their priorities', async () => {
    expect(await orderOf('/inherited')).toEqual(['base 20', 'global 10', 'global', 'global, second', 'global -100']);
    order.length = 0;
    expect(await orderOf('/replaced')).toEqual(['global 10', 'global', 'global, second', 'subclass', 'global -100']);
  });

  it('is computed at startup: what a decorator records later does not change it', async () => {
    const uses = getMetadataArgsStorage().filterInterceptorUsesWithTargetAndMethod(OrderedController, undefined);
    try {
      for (const use of uses) use.priority = 100;
      expect((await orderOf('/order/one'))[0]).toBe('global 10');
    } finally {
      for (const use of uses) delete use.priority;
    }
  });
});
