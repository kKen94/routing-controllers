import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { createKoaServer } from '../../src/koa';
import { serve } from '../utilities/listen';

describe('koa trailing slashes', () => {
  @Controller('/posts')
  class PostController {
    @Get('/')
    getAll(): string {
      return '<html><body>All posts</body></html>';
    }
  }

  const server = serve(() => createKoaServer({ controllers: [PostController] }));

  it('get should respond to request without a traling slash', async () => {
    const response = await fetch(`${server.url}/posts`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>All posts</body></html>');
  });

  it('get should respond to request with a traling slash', async () => {
    const response = await fetch(`${server.url}/posts/`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>All posts</body></html>');
  });
});
