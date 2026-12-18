import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Interceptor } from '../../src/decorators/interceptor.decorator';
import { UseInterceptor } from '../../src/decorators/use-interceptor.decorator';
import { drivers } from '../utilities/drivers';
import type { Action } from '../../src/interfaces/action.interface';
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
