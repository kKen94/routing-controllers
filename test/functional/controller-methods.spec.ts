import { ContentType } from '../../src/decorators/content-type.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { Delete } from '../../src/decorators/delete.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Head } from '../../src/decorators/head.decorator';
import { Header } from '../../src/decorators/header.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Method } from '../../src/decorators/method.decorator';
import { Patch } from '../../src/decorators/patch.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { Put } from '../../src/decorators/put.decorator';
import { UnauthorizedError } from '../../src/http-error/unauthorized-error';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { later, laterRejected } from '../utilities/requests';
import { PROBLEM_JSON, problem } from '../utilities/problems';

describe.each(drivers)('controller methods on %s', (driver, create) => {
  @Controller()
  class UserController {
    @Get('/users')
    getAll(): string {
      return '<html><body>All users</body></html>';
    }

    @Post('/users')
    post(): string {
      return '<html><body>Posting user</body></html>';
    }

    @Put('/users')
    put(): string {
      return '<html><body>Putting user</body></html>';
    }

    @Patch('/users')
    patch(): string {
      return '<html><body>Patching user</body></html>';
    }

    @Delete('/users')
    delete(): string {
      return '<html><body>Removing user</body></html>';
    }

    @Head('/users')
    head(): string {
      return '<html><body>Removing user</body></html>';
    }

    @Method('post', '/categories')
    postCategories(): string {
      return '<html><body>Posting categories</body></html>';
    }

    @Method('delete', '/categories')
    getCategories(): string {
      return '<html><body>Get categories</body></html>';
    }

    @Get('/users/:id')
    getUserById(): string {
      return '<html><body>One user</body></html>';
    }

    @Get(/\/categories\/[\d+]/)
    getCategoryById(): string {
      return '<html><body>One category</body></html>';
    }

    @Get(/^\/posts\/(?<id>\d+)$/)
    getPostById(): string {
      return '<html><body>One post</body></html>';
    }

    @Get('/posts-from-db')
    getPostFromDb(): Promise<string> {
      return later('<html><body>resolved later</body></html>');
    }

    @Get('/posts-from-failed-db')
    getPostFromFailedDb(): Promise<string> {
      return laterRejected('<html><body>cannot connect to a database</body></html>');
    }
  }

  @JsonController('/return/json')
  class ReturnJsonController {
    @Get('/undefined')
    returnUndefined(): undefined {
      return undefined;
    }

    @Get('/null')
    returnNull(): null {
      return null;
    }
  }

  @Controller('/return/normal')
  class ReturnNormalController {
    @Get('/undefined')
    returnUndefined(): undefined {
      return undefined;
    }

    @Get('/null')
    returnNull(): null {
      return null;
    }
  }

  @JsonController('/json-controller')
  class ContentTypeController {
    @Get('/text-html')
    @ContentType('text/html')
    returnHtml(): string {
      return '<html>Test</html>';
    }

    @Get('/text-plain')
    @ContentType('text/plain')
    returnString(): string {
      return 'Test';
    }

    @Get('/string')
    returnJsonString(): string {
      return 'A "quoted" string';
    }

    @Get('/custom-type')
    @ContentType('custom')
    returnCustomType(): string {
      return 'Test';
    }

    @Get('/csv-header')
    @Header('Content-Type', 'text/csv')
    returnCsv(): string {
      return 'a,b';
    }

    // The @Header() is set after the @ContentType(), and is what the client gets.
    @Get('/two-types')
    @ContentType('application/json')
    @Header('Content-Type', 'text/csv')
    returnTwoTypes(): string {
      return 'a,b';
    }

    @Get('/text-plain-error')
    @ContentType('text/plain')
    textError(): never {
      throw new UnauthorizedError();
    }

    @Get('/json-error')
    jsonError(): never {
      throw new UnauthorizedError();
    }
  }

  // A content type that names JSON makes the actions of a plain controller JSON actions.
  @Controller('/text-controller')
  class JsonContentTypeController {
    @Get('/json-string')
    @ContentType('application/json')
    returnJsonString(): string {
      return 'A "quoted" string';
    }

    @Get('/vendor-json-error')
    @ContentType('application/vnd.api+json')
    vendorJsonError(): never {
      throw new UnauthorizedError();
    }

    @Get('/json-header')
    @Header('content-type', 'application/json')
    returnJsonHeader(): string {
      return 'A "quoted" string';
    }

    @Get('/upper-case-json')
    @ContentType('Application/JSON')
    returnUpperCaseJson(): string {
      return 'A "quoted" string';
    }

    @Get('/json-header-error')
    @Header('content-type', 'application/json')
    jsonHeaderError(): never {
      throw new UnauthorizedError();
    }
  }

  const server = serve(() =>
    create({
      controllers: [
        UserController,
        ReturnJsonController,
        ReturnNormalController,
        ContentTypeController,
        JsonContentTypeController,
      ],
    }),
  );

  it('get should respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/users`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>All users</body></html>');
  });

  it('post respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/users`, { method: 'POST' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>Posting user</body></html>');
  });

  it('put respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/users`, { method: 'PUT' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>Putting user</body></html>');
  });

  it('patch respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/users`, { method: 'PATCH' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>Patching user</body></html>');
  });

  it('delete respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/users`, { method: 'DELETE' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>Removing user</body></html>');
  });

  it('head respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/users`, { method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('');
  });

  it('custom method (post) respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/categories`, { method: 'POST' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>Posting categories</body></html>');
  });

  it('custom method (delete) respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/categories`, { method: 'DELETE' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>Get categories</body></html>');
  });

  it('route should work with parameter', async () => {
    const response = await fetch(`${server.url}/users/umed`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>One user</body></html>');
  });

  it('route should work with regexp parameter', async () => {
    const response = await fetch(`${server.url}/categories/1`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>One category</body></html>');
  });

  it('should respond with 404 when regexp does not match', async () => {
    expect((await fetch(`${server.url}/categories/umed`)).status).toBe(404);
  });

  it('route should work with string regexp parameter', async () => {
    const response = await fetch(`${server.url}/posts/1`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>One post</body></html>');
  });

  it('should respond with 404 when string regexp does not match', async () => {
    expect((await fetch(`${server.url}/posts/U`)).status).toBe(404);
  });

  it('should return result from a promise', async () => {
    const response = await fetch(`${server.url}/posts-from-db`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>resolved later</body></html>');
  });

  it('should respond with 500 if promise failed', async () => {
    const response = await fetch(`${server.url}/posts-from-failed-db`);
    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    // A rejection with something that is not an HttpError is a fault of the server: what it carries stays on the
    // server.
    expect(await response.text()).toBe('Internal Server Error');
  });

  it('should respond with 204 No Content when null returned in action', async () => {
    let response = await fetch(`${server.url}/return/normal/null`);
    expect(response.status).toBe(204);
    expect(response.headers.get('content-type')).toBeNull();
    expect(await response.text()).toBe('');

    response = await fetch(`${server.url}/return/json/null`);
    expect(response.status).toBe(204);
    expect(response.headers.get('content-type')).toBeNull();
    expect(await response.text()).toBe('');
  });

  it('should respond with 404 Not Found text when undefined returned in action', async () => {
    const response = await fetch(`${server.url}/return/normal/undefined`);
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
  });

  it('should respond with 404 Not Found JSON when undefined returned in action', async () => {
    const response = await fetch(`${server.url}/return/json/undefined`);
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
  });

  it("should respond with 200 and text/html even in json controller's method", async () => {
    const response = await fetch(`${server.url}/json-controller/text-html`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html>Test</html>');
  });

  it("should respond with 200 and text/plain even in json controller's method", async () => {
    const response = await fetch(`${server.url}/json-controller/text-plain`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await response.text()).toBe('Test');
  });

  it("sends a string that a json controller's method returns as a JSON string", async () => {
    const response = await fetch(`${server.url}/json-controller/string`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toBe('A "quoted" string');
  });

  it('sends the result in the content type of a header, whatever the letter case', async () => {
    for (const path of ['csv-header', 'two-types']) {
      const csv = await fetch(`${server.url}/json-controller/${path}`);
      expect(csv.headers.get('content-type')).toBe('text/csv; charset=utf-8');
      expect(await csv.text()).toBe('a,b');
    }
    for (const path of ['json-header', 'upper-case-json']) {
      const json = await fetch(`${server.url}/text-controller/${path}`);
      expect(json.headers.get('content-type')).toMatch(/^application\/json/i);
      expect(await json.json()).toBe('A "quoted" string');
    }
    // The action is a JSON one, as with @ContentType().
    const error = await fetch(`${server.url}/text-controller/json-header-error`);
    expect([error.status, error.headers.get('content-type')]).toEqual([401, PROBLEM_JSON]);
  });

  it('sends a content type that is not a media type as each framework does', async () => {
    const response = await fetch(`${server.url}/json-controller/custom-type`);
    expect(response.status).toBe(200);
    // Express looks the value up as a file extension, finds none and sends HTML; the Koa driver keeps it as written.
    expect(response.headers.get('content-type')).toBe(driver === 'koa' ? 'custom' : 'text/html; charset=utf-8');
  });

  it("answers the errors of a json controller's method as problem details, whatever its content type", async () => {
    const response = await fetch(`${server.url}/json-controller/text-plain-error`);
    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
    expect(await response.json()).toEqual(problem(401, 'UnauthorizedError'));
  });

  it("should respond with 401 and aplication/json when UnauthorizedError is thrown in standard json controller's method", async () => {
    const response = await fetch(`${server.url}/json-controller/json-error`);
    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
    expect(await response.json()).toHaveProperty('name', 'UnauthorizedError');
  });

  it("sends a string as a JSON string from a plain controller's method whose content type is JSON", async () => {
    const response = await fetch(`${server.url}/text-controller/json-string`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toBe('A "quoted" string');
  });

  it("answers the errors of a plain controller's method whose content type is a JSON type as JSON", async () => {
    const response = await fetch(`${server.url}/text-controller/vendor-json-error`);
    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
    expect(await response.json()).toHaveProperty('name', 'UnauthorizedError');
  });
});
