import { ContentType } from '../../src/decorators/content-type.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Header } from '../../src/decorators/header.decorator';
import { HttpCode } from '../../src/decorators/http-code.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Location } from '../../src/decorators/location.decorator';
import { OnUndefined } from '../../src/decorators/on-undefined.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { Redirect } from '../../src/decorators/redirect.decorator';
import { HttpError } from '../../src/http-error/http-error';
import { OnNull } from '../../src/index';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';
import { problem } from '../utilities/problems';

describe.each(drivers)('other controller decorators on %s', (driver, create) => {
  class QuestionNotFoundError extends HttpError {
    constructor() {
      super(404, `Question was not found!`);
      // The pattern of earlier versions, which user code may still have: it keeps working.
      Object.setPrototypeOf(this, QuestionNotFoundError.prototype);
    }
  }

  @Controller()
  class OtherDectoratorsController {
    @Post('/users')
    @HttpCode(201)
    getUsers(): string {
      return '<html><body>User has been created</body></html>';
    }

    @Get('/admin')
    @HttpCode(403)
    getAdmin(): string {
      return '<html><body>Access is denied</body></html>';
    }

    @Get('/posts/:id')
    @OnNull(404)
    getPost(@Param('id') id: number): Promise<string | null | undefined> {
      if (id === 1) return Promise.resolve('Post');
      if (id === 2) return Promise.resolve('');
      if (id === 3) return Promise.resolve(null);
      return Promise.resolve(undefined);
    }

    @Get('/photos/:id')
    @OnUndefined(201)
    getPhoto(@Param('id') id: number): Promise<string | null | undefined> | undefined {
      if (id === 4) return undefined;
      if (id === 1) return Promise.resolve('Photo');
      if (id === 2) return Promise.resolve('');
      if (id === 3) return Promise.resolve(null);
      return Promise.resolve(undefined);
    }

    @Get('/homepage')
    @ContentType('text/html; charset=utf-8')
    getHomepage(): string {
      return '<html><body>Hello world</body></html>';
    }

    @Get('/textpage')
    @ContentType('text/plain; charset=utf-8')
    getTextpage(): string {
      return 'Hello text';
    }

    @Get('/userdash')
    @Header('authorization', 'Barer abcdefg')
    @Header('development-mode', 'enabled')
    getUserdash(): string {
      return '<html><body>Hello, User</body></html>';
    }

    @Get('/github')
    @Location('http://github.com')
    getToGithub(): string {
      return '<html><body>Hello, github</body></html>';
    }

    @Get('/github-redirect')
    @Redirect('http://github.com')
    goToGithub(): void {
      // The decorator gives the target: the action returns nothing that would replace it.
    }
  }

  @JsonController()
  class JsonOtherDectoratorsController {
    @Get('/questions/:id')
    @OnUndefined(QuestionNotFoundError)
    getPosts(@Param('id') id: number): Promise<string | undefined> {
      return Promise.resolve(id === 1 ? 'Question' : undefined);
    }
  }

  const server = serve(() => create({ controllers: [OtherDectoratorsController, JsonOtherDectoratorsController] }));

  it('should return httpCode set by @HttpCode decorator', async () => {
    const response = await fetch(`${server.url}/users`, jsonRequest({ name: 'Umed' }));
    expect(response.status).toBe(201);
    expect(await response.text()).toBe('<html><body>User has been created</body></html>');

    const admin = await fetch(`${server.url}/admin`);
    expect(admin.status).toBe(403);
    expect(await admin.text()).toBe('<html><body>Access is denied</body></html>');
  });

  it('should return custom code when @OnNull', async () => {
    let response = await fetch(`${server.url}/posts/1`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('Post');

    response = await fetch(`${server.url}/posts/2`);
    expect(response.status).toBe(200);

    response = await fetch(`${server.url}/posts/3`);
    expect(response.status).toBe(404);

    // undefined gives 404 by default
    response = await fetch(`${server.url}/posts/4`);
    expect(response.status).toBe(404);

    response = await fetch(`${server.url}/posts/5`);
    expect(response.status).toBe(404);
  });

  it('should return custom error message and code when @OnUndefined is used with Error class', async () => {
    const response = await fetch(`${server.url}/questions/1`);
    expect(response.status).toBe(200);
    expect(await response.json()).toBe('Question');

    for (const id of [2, 3]) {
      const missing = await fetch(`${server.url}/questions/${id}`);
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual(problem(404, 'QuestionNotFoundError', 'Question was not found!'));
    }
  });

  it('should return custom code when @OnUndefined', async () => {
    let response = await fetch(`${server.url}/photos/1`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('Photo');

    response = await fetch(`${server.url}/photos/2`);
    expect(response.status).toBe(200);

    response = await fetch(`${server.url}/photos/3`);
    expect(response.status).toBe(204);

    response = await fetch(`${server.url}/photos/4`);
    expect(response.status).toBe(201);

    response = await fetch(`${server.url}/photos/5`);
    expect(response.status).toBe(201);
  });

  it('should return content-type in the response when @ContentType is used', async () => {
    const response = await fetch(`${server.url}/homepage`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>Hello world</body></html>');
  });

  it('should return content-type in the response when @ContentType is used with text/plain', async () => {
    const response = await fetch(`${server.url}/textpage`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await response.text()).toBe('Hello text');
  });

  it('should return response with custom headers when @Header is used', async () => {
    const response = await fetch(`${server.url}/userdash`);
    expect(response.status).toBe(200);
    expect(response.headers.get('authorization')).toBe('Barer abcdefg');
    expect(response.headers.get('development-mode')).toBe('enabled');
    expect(await response.text()).toBe('<html><body>Hello, User</body></html>');
  });

  it('should relocate to new location when @Location is used', async () => {
    const response = await fetch(`${server.url}/github`);
    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBe('http://github.com');
  });

  it('should redirect to the target of @Redirect when the action returns nothing', async () => {
    const response = await fetch(`${server.url}/github-redirect`, { redirect: 'manual' });
    expect(response.status).toBe(302);
    // Koa writes absolute targets through the URL class, which gives an origin its path.
    expect(response.headers.get('location')).toBe(driver === 'koa' ? 'http://github.com/' : 'http://github.com');
  });
});
