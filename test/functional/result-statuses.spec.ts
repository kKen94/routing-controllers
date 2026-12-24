import { join } from 'node:path';
import type Koa from 'koa';
import type { Application } from 'express';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { HttpCode } from '../../src/decorators/http-code.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { OnNull } from '../../src/decorators/on-null.decorator';
import { OnUndefined } from '../../src/decorators/on-undefined.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { Redirect } from '../../src/decorators/redirect.decorator';
import { Render } from '../../src/decorators/render.decorator';
import { NotFoundError } from '../../src/http-error/not-found-error';
import type { RoutingControllersOptions } from '../../src/index';
import { createExpressServer } from '../../src/express';
import { createKoaServer } from '../../src/koa';
import { serve } from '../utilities/listen';
import type { Listenable } from '../utilities/listen';

// Both drivers give a result its status by the same rules: a redirect takes the 3xx of @HttpCode, else 302; redirects
// and pages always send their Location or their page, whatever the statuses of null and undefined; null is a 204
// unless @OnNull or the nullResultCode default says otherwise, whatever @HttpCode says; and the bodies of null and
// undefined are the same on both.

@JsonController('/redirects')
class RedirectStatusController {
  @Get('/moved')
  @HttpCode(301)
  @Redirect('/target')
  moved(): void {
    // Redirects to the template.
  }

  @Post('/temporary')
  @HttpCode(307)
  @Redirect('/target')
  temporary(): void {
    // Redirects to the template.
  }

  @Post('/permanent')
  @HttpCode(308)
  @Redirect('/target')
  permanent(): void {
    // Redirects to the template.
  }

  @Get('/first')
  @HttpCode(300)
  @Redirect('/target')
  first(): void {
    // Redirects to the template.
  }

  @Get('/last')
  @HttpCode(399)
  @Redirect('/target')
  last(): void {
    // Redirects to the template.
  }

  @Get('/created')
  @HttpCode(201)
  @Redirect('/target')
  created(): void {
    // Redirects to the template.
  }

  @Get('/gone')
  @HttpCode(410)
  @Redirect('/target')
  gone(): void {
    // Redirects to the template.
  }

  @Get('/undefined')
  @Redirect('/target')
  undefinedResult(): undefined {
    return undefined;
  }

  @Get('/null')
  @Redirect('/target')
  nullResult(): null {
    return null;
  }

  @Get('/declared-codes')
  @OnUndefined(204)
  @OnNull(404)
  @Redirect('/target')
  declaredCodes(): undefined {
    return undefined;
  }

  @Get('/missing/:found')
  @OnUndefined(NotFoundError)
  @Redirect('/posts/:id')
  missing(): { id: number } | undefined {
    return undefined;
  }
}

@JsonController('/results')
class NullResultController {
  @Get('/null-created')
  @HttpCode(201)
  nullCreated(): null {
    return null;
  }

  @Get('/null-code')
  @OnNull(404)
  nullCode(): null {
    return null;
  }

  @Get('/null-ok')
  @OnNull(200)
  nullOk(): null {
    return null;
  }

  @Get('/undefined-code')
  @OnUndefined(201)
  undefinedCode(): undefined {
    return undefined;
  }

  @Get('/found/:id')
  @OnNull(NotFoundError)
  found(@Param('id') id: number): { id: number } | null {
    return id === 1 ? { id } : null;
  }
}

@Controller('/text-results')
class TextNullResultController {
  @Get('/null-code')
  @OnNull(404)
  nullCode(): null {
    return null;
  }

  @Get('/undefined-code')
  @OnUndefined(201)
  undefinedCode(): undefined {
    return undefined;
  }
}

@Controller('/pages')
class PageController {
  @Get('/null')
  @Render('sample-text-file.txt')
  nullPage(): null {
    return null;
  }

  @Get('/undefined')
  @Render('sample-text-file.txt')
  undefinedPage(): undefined {
    return undefined;
  }

  @Get('/created')
  @HttpCode(201)
  @Render('sample-text-file.txt')
  created(): unknown {
    return { name: 'created' };
  }

  @Get('/missing')
  @OnUndefined(NotFoundError)
  @Render('sample-text-file.txt')
  missing(): undefined {
    return undefined;
  }
}

const controllers = [RedirectStatusController, NullResultController, TextNullResultController, PageController];

/**
 * The page of a template rendered with the given locals: the name they hold, if any.
 */
function pageOf(locals: { name?: unknown }): string {
  return `page of ${typeof locals.name === 'string' ? locals.name : 'nobody'}`;
}

/**
 * An Express server whose view engine renders every page of a .txt template as the name it receives.
 */
function expressServer(options: RoutingControllersOptions): Listenable {
  const app: Application = createExpressServer(options);
  app.engine('txt', (_path: string, locals: object, callback: (error: Error | null, html?: string) => void) => {
    callback(null, pageOf(locals));
  });
  app.set('views', join(__dirname, '../resources'));
  return app;
}

/**
 * A Koa server whose contexts render every page as the name it receives, as @koa/ejs gives them render().
 */
function koaServer(options: RoutingControllersOptions): Listenable {
  const app: Koa = createKoaServer(options);
  Object.assign(app.context, {
    render(this: Koa.Context, _template: string, locals: { name?: unknown }): Promise<void> {
      this.type = 'html';
      this.body = pageOf(locals);
      return Promise.resolve();
    },
  });
  return app;
}

describe.each([
  ['express', expressServer],
  ['koa', koaServer],
] as const)('the statuses of the results on %s', (_driver, create) => {
  describe('without defaults', () => {
    const server = serve(() => create({ controllers }));

    async function redirect(path: string, method = 'GET'): Promise<[number, string | null]> {
      const response = await fetch(`${server.url}${path}`, { method, redirect: 'manual' });
      return [response.status, response.headers.get('location')];
    }

    it('redirect with the 3xx status of @HttpCode', async () => {
      expect(await redirect('/redirects/moved')).toEqual([301, '/target']);
      expect(await redirect('/redirects/temporary', 'POST')).toEqual([307, '/target']);
      expect(await redirect('/redirects/permanent', 'POST')).toEqual([308, '/target']);
      expect(await redirect('/redirects/first')).toEqual([300, '/target']);
      expect(await redirect('/redirects/last')).toEqual([399, '/target']);
    });

    it('redirect with a 302 when @HttpCode gives no 3xx status', async () => {
      expect(await redirect('/redirects/created')).toEqual([302, '/target']);
      expect(await redirect('/redirects/gone')).toEqual([302, '/target']);
    });

    it('redirect whatever the statuses of @OnUndefined and @OnNull', async () => {
      expect(await redirect('/redirects/declared-codes')).toEqual([302, '/target']);
    });

    it('throw the error class of @OnUndefined for a redirect, as for any action', async () => {
      const response = await fetch(`${server.url}/redirects/missing/no`, { redirect: 'manual' });
      expect(response.status).toBe(404);
      expect(response.headers.get('location')).toBeNull();
    });

    it('throw the error class of @OnNull for null alone', async () => {
      const found = await fetch(`${server.url}/results/found/1`);
      expect([found.status, await found.json()]).toEqual([200, { id: 1 }]);
      expect((await fetch(`${server.url}/results/found/2`)).status).toBe(404);
    });

    it('answer null with a 204, whatever @HttpCode says', async () => {
      const response = await fetch(`${server.url}/results/null-created`);
      expect(response.status).toBe(204);
      expect(await response.text()).toBe('');
    });

    it('send null as JSON with the status of @OnNull on a JSON action', async () => {
      for (const [path, status] of [
        ['/results/null-code', 404],
        ['/results/null-ok', 200],
      ] as const) {
        const response = await fetch(`${server.url}${path}`);
        expect(response.status).toBe(status);
        expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
        expect(await response.text()).toBe('null');
      }
    });

    it('send an empty body for undefined with the status of @OnUndefined', async () => {
      for (const path of ['/results/undefined-code', '/text-results/undefined-code']) {
        const response = await fetch(`${server.url}${path}`);
        expect(response.status).toBe(201);
        expect(response.headers.get('content-type')).toBeNull();
        expect(await response.text()).toBe('');
      }
    });

    it('send an empty body for null with the status of @OnNull on an action that is not JSON', async () => {
      const response = await fetch(`${server.url}/text-results/null-code`);
      expect(response.status).toBe(404);
      expect(response.headers.get('content-type')).toBeNull();
      expect(await response.text()).toBe('');
    });

    it('render the page of a null or an undefined result', async () => {
      for (const path of ['/pages/null', '/pages/undefined']) {
        const response = await fetch(`${server.url}${path}`);
        expect([response.status, await response.text()]).toEqual([200, 'page of nobody']);
      }
    });

    it('render the page with the status of @HttpCode', async () => {
      const response = await fetch(`${server.url}/pages/created`);
      expect([response.status, await response.text()]).toEqual([201, 'page of created']);
    });

    it('throw the error class of @OnUndefined for a page, as for any action', async () => {
      expect((await fetch(`${server.url}/pages/missing`)).status).toBe(404);
    });
  });

  describe('with the defaults of the results', () => {
    const server = serve(() => create({ controllers, defaults: { nullResultCode: 404, undefinedResultCode: 204 } }));

    it('redirect whatever the defaults of null and undefined', async () => {
      for (const path of ['/redirects/undefined', '/redirects/null']) {
        const response = await fetch(`${server.url}${path}`, { redirect: 'manual' });
        expect([response.status, response.headers.get('location')]).toEqual([302, '/target']);
      }
    });

    it('render the page whatever the defaults of null and undefined', async () => {
      for (const path of ['/pages/null', '/pages/undefined']) {
        const response = await fetch(`${server.url}${path}`);
        expect([response.status, await response.text()]).toEqual([200, 'page of nobody']);
      }
    });

    it('answer null with the nullResultCode default, whatever @HttpCode says', async () => {
      const response = await fetch(`${server.url}/results/null-created`);
      expect(response.status).toBe(404);
      expect(await response.text()).toBe('null');
    });
  });
});
