import koaEjs from '@koa/ejs';
import type { Context } from 'koa';
import { join } from 'node:path';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Render } from '../../src/decorators/render.decorator';
import { Ctx } from '../../src/index';
import { createKoaServer } from '../../src/koa';
import { serve } from '../utilities/listen';
import { later } from '../utilities/requests';

describe('koa template rendering', () => {
  @Controller()
  class RenderController {
    @Get('/index')
    @Render('ejs-render-test-spec')
    index(): unknown {
      return {
        name: 'Routing-controllers',
      };
    }

    @Get('/async-iterable')
    @Render('ejs-render-test-spec')
    asyncIterable(): unknown {
      return {
        name: 'Routing-controllers',
        async *[Symbol.asyncIterator]() {
          yield await later('a value');
        },
      };
    }

    @Get('/no-variables')
    @Render('ejs-render-test-locals-spec')
    noVariables(@Ctx() ctx: Context): string {
      ctx.locals = { name: 'from the locals', myVariable: 'my-variable' };
      // A result that is not an object gives the template no variables of its own.
      return 'Routing-controllers';
    }

    @Get('/locals')
    @Render('ejs-render-test-locals-spec')
    locals(@Ctx() ctx: Context): unknown {
      ctx.locals = {
        myVariable: 'my-variable',
      };

      return {
        name: 'Routing-controllers',
      };
    }
  }

  const server = serve(() => {
    const app = createKoaServer({ controllers: [RenderController] });
    koaEjs(app, {
      root: join(__dirname, '../resources'),
      layout: false,
      viewExt: 'html', // Auto-appended to template name
      cache: false,
    });
    return app;
  });

  it('should render a template and use given variables', async () => {
    const response = await fetch(`${server.url}/index`);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('<html>');
    expect(html).toContain('<body>');
    expect(html).toContain('Routing-controllers');
    expect(html).toContain('</body>');
    expect(html).toContain('</html>');
  });

  it('gives the fields of an async iterable to the template, as those of any object', async () => {
    expect(await (await fetch(`${server.url}/async-iterable`)).text()).toContain('Routing-controllers');
  });

  it('renders a template with the locals only when the result is not an object', async () => {
    const response = await fetch(`${server.url}/no-variables`);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('from the locals');
    expect(html).toContain('my-variable');
    expect(html).not.toContain('Routing-controllers');
  });

  it('should render a template with given variables and locals variables', async () => {
    const response = await fetch(`${server.url}/locals`);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('<html>');
    expect(html).toContain('<body>');
    expect(html).toContain('Routing-controllers');
    expect(html).toContain('my-variable');
    expect(html).toContain('</body>');
    expect(html).toContain('</html>');
  });
});
