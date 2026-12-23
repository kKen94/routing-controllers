import { createHmac } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Response as ExpressResponse } from 'express';
import type { Context } from 'koa';
import multer from 'multer';
import { Body, Ctx, Get, HttpError, JsonController, Post, Res, type AnyClass } from '../../src';
import { createExpressServer, type ExpressServerOptions } from '../../src/express';
import { createKoaServer } from '../../src/koa';
import type { RoutingControllersOptions } from '../../src';
import { routingControllersToSpec } from '../../src/openapi';
import { exportsOf } from '../utilities/document-examples';
import { listen } from '../utilities/listen';
import { jsonRequest, later } from '../utilities/requests';

// The recipes of docs/recipes.md, run as they are written there, each found by a text of its example.

/** What a test does with a server of Express, which closes after it. */
async function withServer(options: RoutingControllersOptions, use: (url: string) => Promise<void>): Promise<void> {
  const server = await listen(createExpressServer(options));
  try {
    await use(server.url);
  } finally {
    await server.close();
  }
}

describe('the recipe', () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'recipes-'));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true });
  });

  it('loads the classes of the files of a folder in the order of their names', async () => {
    const { loadClasses } = exportsOf('function loadClasses') as {
      loadClasses: (folder: URL, ending: string) => Promise<AnyClass[]>;
    };
    await mkdir(join(folder, 'users'));
    await writeFile(join(folder, 'users', 'b.controller.js'), 'exports.B = class B {}; exports.limit = 5;');
    await writeFile(join(folder, 'a.controller.js'), 'exports.A = class A {};');
    await writeFile(join(folder, 'other.js'), 'exports.Other = class Other {};');

    const classes = await loadClasses(pathToFileURL(`${folder}/`), '.controller.js');
    expect(classes.map(cls => cls.name)).toEqual(['A', 'B']);
  });

  it('validates a route parameter', async () => {
    const { FileController } = exportsOf('class FilePath') as Record<string, AnyClass>;
    await withServer({ controllers: [FileController!] }, async url => {
      const id = '0b2ae1f6-6c1d-4b3f-9a52-0c5d0f1e2a3b';
      expect(await (await fetch(`${url}/files/${id}`)).json()).toEqual({ id });
      const response = await fetch(`${url}/files/7`);
      expect(response.status).toBe(400);
      expect(((await response.json()) as { errors: object[] }).errors).toMatchObject([
        { constraints: { isUuid: 'id must be a UUID' } },
      ]);
    });
  });

  it('sends a file to download', async () => {
    await writeFile(join(folder, '2025.csv'), 'a,b\n');
    // The folder of the example is /srv/reports/.
    class FolderURL extends URL {
      constructor(url: string, base?: URL) {
        super(base === undefined ? pathToFileURL(`${folder}/`).href : url, base);
      }
    }
    const { ReportFileController } = exportsOf('class ReportFileController', { URL: FolderURL }) as Record<
      string,
      AnyClass
    >;
    await withServer({ controllers: [ReportFileController!] }, async url => {
      const response = await fetch(`${url}/reports/2025`);
      expect(response.headers.get('content-disposition')).toBe('attachment; filename="report 2025.csv"');
      expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
      expect(await response.text()).toBe('a,b\n');
      expect((await fetch(`${url}/reports/2024`)).status).toBe(404);
    });
  });

  it('runs code after the response was sent', async () => {
    const sendWelcome = jest.fn(() => Promise.reject(new Error('no mail server')));
    const logged = Promise.withResolvers<string>();
    const { CustomerController } = exportsOf('const AfterResponse', {
      NewCustomer: Object,
      logger: { error: logged.resolve },
      sendWelcome,
    }) as Record<string, AnyClass>;
    await withServer({ controllers: [CustomerController!] }, async url => {
      const response = await fetch(`${url}/customers`, jsonRequest({ email: 'ada@example.com' }));
      expect(await response.json()).toEqual({ created: 'ada@example.com' });
      expect(await logged.promise).toBe('no mail server');
      expect(sendWelcome).toHaveBeenCalledTimes(1);
    });
  });

  it('checks the signature of a webhook', async () => {
    const info = jest.fn();
    const { WebhookController } = exportsOf('class WebhookController', {
      logger: { info },
      webhookSecret: 'secret',
    }) as Record<string, AnyClass>;
    const body = '{ "type": "paid",  "orderId": 7 }';
    const send = (url: string, signature: string): Promise<Response> =>
      fetch(`${url}/webhooks/orders`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-signature': signature },
        body,
      });
    await withServer({ controllers: [WebhookController!] }, async url => {
      expect((await send(url, createHmac('sha256', 'secret').update(body).digest('hex'))).status).toBe(204);
      expect(info.mock.calls).toEqual([['Order 7: paid']]);
      expect((await send(url, createHmac('sha256', 'other').update(body).digest('hex'))).status).toBe(401);
      expect((await send(url, 'no signature')).status).toBe(401);
    });
    expect(info).toHaveBeenCalledTimes(1);
  });

  it('writes a request id in every log line', async () => {
    const info = jest.fn<void, [string]>();
    const { RequestId, log } = exportsOf('class RequestId', { logger: { info } }) as {
      RequestId: AnyClass;
      log: (message: string) => void;
    };
    @JsonController('/ids')
    class IdController {
      @Post('/')
      async post(@Body() body: { fail: boolean }): Promise<object> {
        await later(undefined);
        log('action');
        if (body.fail) throw new HttpError(409);
        return {};
      }
    }
    const errorFormatter: RoutingControllersOptions['errorFormatter'] = (_error, _action, response) => {
      log('error');
      return response;
    };
    await withServer({ controllers: [IdController], middlewares: [RequestId], errorFormatter }, async url => {
      const first = (await fetch(`${url}/ids`, jsonRequest({ fail: false }))).headers.get('x-request-id')!;
      const second = (await fetch(`${url}/ids`, jsonRequest({ fail: true }))).headers.get('x-request-id')!;
      expect(info.mock.calls.flat()).toEqual([`[${first}] action`, `[${second}] action`, `[${second}] error`]);
      expect(first).not.toBe(second);
    });
    log('start');
    expect(info).toHaveBeenLastCalledWith('[no request] start');
  });

  it('pages a list, and describes the page', async () => {
    const findAndCount = jest.fn(() => Promise.resolve([[{ title: 'Emma' }], 41]));
    const { BookController } = exportsOf('function PageOf', { books: { findAndCount } }) as Record<string, AnyClass>;
    await withServer({ controllers: [BookController!] }, async url => {
      const response = await fetch(`${url}/books?page=3&limit=5`);
      expect(await response.json()).toEqual({ items: [{ title: 'Emma' }], total: 41 });
      expect((await fetch(`${url}/books`)).status).toBe(200);
      expect((await fetch(`${url}/books?limit=500`)).status).toBe(400);
    });
    expect(findAndCount.mock.calls).toEqual([[{ skip: 10, take: 5 }], [{ skip: 0, take: 20 }]]);

    const { schemas } = routingControllersToSpec({ controllers: [BookController!] }).components!;
    expect(schemas).toMatchObject({
      BookPage: {
        properties: {
          items: { type: 'array', items: { $ref: '#/components/schemas/Book' } },
          total: { type: 'integer' },
        },
        required: ['items', 'total'],
      },
      Book: { properties: { title: { type: 'string' } } },
    });
    expect(schemas).not.toHaveProperty('Page');
  });

  it('sets a cookie on a response', async () => {
    const signIn = jest.fn(() => Promise.resolve('t1'));
    const { LoginController } = exportsOf('class LoginController', { Credentials: Object, signIn }) as Record<
      string,
      AnyClass
    >;
    await withServer({ controllers: [LoginController!] }, async url => {
      const response = await fetch(`${url}/sessions`, jsonRequest({ email: 'ada@example.com', password: 'p' }));
      expect(response.headers.get('set-cookie')).toBe('token=t1; Path=/; HttpOnly; Secure; SameSite=Lax');
      expect(await response.json()).toEqual({ signedIn: true });
    });
  });

  it('sends a cookie with the error that comes after it', async () => {
    @JsonController('/late')
    class LateController {
      @Get('/')
      get(@Res() response: ExpressResponse): never {
        response.cookie('token', 't1');
        throw new HttpError(409);
      }
    }
    await withServer({ controllers: [LateController] }, async url => {
      const response = await fetch(`${url}/late`);
      expect([response.status, response.headers.get('set-cookie')]).toEqual([409, 'token=t1; Path=/']);
    });
  });

  it('sets a secure cookie on Koa over HTTPS only, which a trusted proxy may take', async () => {
    @JsonController('/sessions')
    class LoginController {
      @Get('/')
      get(@Ctx() context: Context): object {
        context.cookies.set('token', 't1', { secure: true });
        return {};
      }
    }
    const app = createKoaServer({ controllers: [LoginController] });
    const server = await listen(app);
    const get = (): Promise<Response> => fetch(`${server.url}/sessions`, { headers: { 'x-forwarded-proto': 'https' } });
    try {
      expect((await get()).status).toBe(500);
      app.proxy = true;
      expect((await get()).headers.get('set-cookie')).toBe('token=t1; path=/; secure; httponly');
    } finally {
      await server.close();
    }
  });

  it('serves the OpenAPI document and the page of Swagger UI', async () => {
    @JsonController('/pets')
    class PetController {
      @Get('/')
      list(): object[] {
        return [];
      }
    }
    const { app } = exportsOf("app.get('/openapi.json'", { UserController: PetController }) as {
      app: ReturnType<typeof createExpressServer>;
    };
    const server = await listen(app);
    try {
      const document = (await (await fetch(`${server.url}/openapi.json`)).json()) as { paths: object };
      expect(Object.keys(document.paths)).toEqual(['/pets/']);
      const page = await fetch(`${server.url}/docs`);
      expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(await page.text()).toContain("SwaggerUIBundle({ url: '/openapi.json', dom_id: '#ui' })");
    } finally {
      await server.close();
    }
  });

  it('starts a server for a test', async () => {
    const { startServer } = exportsOf('function startServer') as {
      startServer: (options: ExpressServerOptions) => Promise<{ url: string; close: () => void }>;
    };
    @JsonController('/pings')
    class PingController {
      @Get('/')
      get(): object {
        return { pong: true };
      }
    }
    const { url, close } = await startServer({ controllers: [PingController], multer });
    try {
      expect(await (await fetch(`${url}/pings`)).json()).toEqual({ pong: true });
    } finally {
      close();
    }
  });
});
