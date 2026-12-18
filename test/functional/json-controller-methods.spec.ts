import { Delete } from '../../src/decorators/delete.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Head } from '../../src/decorators/head.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Method } from '../../src/decorators/method.decorator';
import { Patch } from '../../src/decorators/patch.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { Put } from '../../src/decorators/put.decorator';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { later, laterRejected } from '../utilities/requests';
import { PROBLEM_JSON, SERVER_ERROR } from '../utilities/problems';

describe.each(drivers)('json-controller methods on %s', (_driver, create) => {
  @JsonController()
  class JsonUserController {
    @Get('/users')
    getAll(): unknown {
      return [
        { id: 1, name: 'Umed' },
        { id: 2, name: 'Bakha' },
      ];
    }

    @Post('/users')
    post(): unknown {
      return {
        status: 'saved',
      };
    }

    @Put('/users')
    put(): unknown {
      return {
        status: 'updated',
      };
    }

    @Patch('/users')
    patch(): unknown {
      return {
        status: 'patched',
      };
    }

    @Delete('/users')
    delete(): unknown {
      return {
        status: 'removed',
      };
    }

    @Head('/users')
    head(): unknown {
      return {
        thisWillNot: 'beSent',
      };
    }

    @Method('post', '/categories')
    postCategories(): unknown {
      return {
        status: 'posted',
      };
    }

    @Method('delete', '/categories')
    getCategories(): unknown {
      return {
        status: 'removed',
      };
    }

    @Get('/users/:id')
    getUserById(): unknown {
      return {
        id: 1,
        name: 'Umed',
      };
    }

    @Get(/\/categories\/[\d+]/)
    getCategoryById(): unknown {
      return {
        id: 1,
        name: 'People',
      };
    }

    @Get(/^\/posts\/(?<id>\d+)$/)
    getPostById(): unknown {
      return {
        id: 1,
        title: 'About People',
      };
    }

    @Get('/posts-from-db')
    getPostFromDb(): Promise<unknown> {
      return later({
        id: 1,
        title: 'Hello database post',
      });
    }

    @Get('/posts-from-failed-db')
    getPostFromFailedDb(): Promise<unknown> {
      return laterRejected({
        code: 10954,
        message: 'Cannot connect to db',
      });
    }
  }

  const server = serve(() => create({ controllers: [JsonUserController] }));

  it('get should respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/users`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual([
      {
        id: 1,
        name: 'Umed',
      },
      {
        id: 2,
        name: 'Bakha',
      },
    ]);
  });

  it('post respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/users`, { method: 'POST' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({
      status: 'saved',
    });
  });

  it('put respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/users`, { method: 'PUT' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({
      status: 'updated',
    });
  });

  it('patch respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/users`, { method: 'PATCH' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({
      status: 'patched',
    });
  });

  it('delete respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/users`, { method: 'DELETE' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({
      status: 'removed',
    });
  });

  it('head respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/users`, { method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.text()).toBe('');
  });

  it('custom method (post) respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/categories`, { method: 'POST' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({
      status: 'posted',
    });
  });

  it('custom method (delete) respond with proper status code, headers and body content', async () => {
    const response = await fetch(`${server.url}/categories`, { method: 'DELETE' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({
      status: 'removed',
    });
  });

  it('route should work with parameter', async () => {
    const response = await fetch(`${server.url}/users/umed`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({
      id: 1,
      name: 'Umed',
    });
  });

  it('route should work with regexp parameter', async () => {
    const response = await fetch(`${server.url}/categories/1`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({
      id: 1,
      name: 'People',
    });
  });

  it('should respond with 404 when regexp does not match', async () => {
    expect((await fetch(`${server.url}/categories/b1`)).status).toBe(404);
  });

  it('route should work with string regexp parameter', async () => {
    const response = await fetch(`${server.url}/posts/1`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({
      id: 1,
      title: 'About People',
    });
  });

  it('should respond with 404 when string regexp does not match', async () => {
    expect((await fetch(`${server.url}/posts/U`)).status).toBe(404);
  });

  it('should return result from a promise', async () => {
    const response = await fetch(`${server.url}/posts-from-db`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({
      id: 1,
      title: 'Hello database post',
    });
  });

  it('should respond with 500 if promise failed', async () => {
    const response = await fetch(`${server.url}/posts-from-failed-db`);
    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
    // A rejection with something that is not an HttpError is a fault of the server: its fields stay on the server.
    expect(await response.json()).toEqual(SERVER_ERROR);
  });
});
