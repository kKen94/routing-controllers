import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { createExpressServer } from '../../src/express';
import { serve } from '../utilities/listen';

describe('controller > base routes functionality', () => {
  @Controller('/posts')
  class PostController {
    @Get('/')
    getAll(): string {
      return '<html><body>All posts</body></html>';
    }

    @Get(/^\/(?<id>\d+)$/)
    getUserById(): string {
      return '<html><body>One post</body></html>';
    }

    @Get(/\/categories\/(\d+)/)
    getCategoryById(): string {
      return '<html><body>One post category</body></html>';
    }

    @Get(/^\/(?<postId>\d+)\/users\/(?<userId>\d+)$/)
    getPostById(): string {
      return '<html><body>One user</body></html>';
    }
  }

  // A base route without a slash, which earlier versions accepted in front of regular expression routes.
  @Controller('articles')
  class ArticleController {
    @Get(/^\/(?<id>\d+)$/)
    getOne(): string {
      return '<html><body>One article</body></html>';
    }
  }

  const server = serve(() => createExpressServer({ controllers: [PostController, ArticleController] }));

  it('get should respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/posts`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>All posts</body></html>');
  });

  it('get should respond with proper status code, headers and body content - regexp route', async () => {
    const response = await fetch(`${server.url}/posts/1`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>One post</body></html>');
  });

  it('get should respond with proper status code, headers and body content - 2nd pass', async () => {
    const response = await fetch(`${server.url}/posts/1/users/2`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>One user</body></html>');
  });

  it('get should respond with proper status code, headers and body content - unanchored regexp route', async () => {
    const response = await fetch(`${server.url}/posts/categories/1`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('<html><body>One post category</body></html>');
  });

  it('gives a base route without a slash a leading one in front of a regexp route', async () => {
    const response = await fetch(`${server.url}/articles/1`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('<html><body>One article</body></html>');
  });

  it('wrong route should respond with 404 error - a route outside the base route', async () => {
    expect((await fetch(`${server.url}/1/users/1`)).status).toBe(404);
  });

  it('wrong route should respond with 404 error - a regexp route outside the base route', async () => {
    expect((await fetch(`${server.url}/categories/1`)).status).toBe(404);
  });

  it('wrong route should respond with 404 error - an unknown route', async () => {
    expect((await fetch(`${server.url}/users/1`)).status).toBe(404);
  });
});
