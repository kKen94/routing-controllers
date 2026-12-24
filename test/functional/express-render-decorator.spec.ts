import express from 'express';
import type { Response } from 'express';
import { IsInt } from '@kken94/class-validator';
import mustacheExpress from 'mustache-express';
import { join } from 'node:path';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Render } from '../../src/decorators/render.decorator';
import { Res } from '../../src/decorators/res.decorator';
import { createExpressServer } from '../../src/express';
import { ResponseSchema } from '../../src/openapi';
import { serve } from '../utilities/listen';
import { later } from '../utilities/requests';

describe('template rendering', () => {
  class Page {
    @IsInt()
    number!: number;
  }

  @Controller()
  class RenderController {
    @Get('/index')
    @Render('render-test-spec.html')
    index(): unknown {
      return {
        name: 'Routing-controllers',
      };
    }

    @Get('/missing-template')
    @Render('no-such-template.html')
    missingTemplate(): unknown {
      return { name: 'Routing-controllers' };
    }

    // The page goes out, not the variables: the server does not validate them.
    @Get('/described')
    @ResponseSchema(Page, { contentType: 'application/json' })
    @Render('render-test-spec.html')
    described(): unknown {
      return { name: 'Routing-controllers' };
    }

    @Get('/no-variables')
    @Render('render-test-locals-spec.html')
    noVariables(@Res() res: Response): string {
      res.locals.myVariable = 'my-variable';
      // A result that is not an object gives the template no variables of its own.
      return 'Routing-controllers';
    }

    @Get('/locals')
    @Render('render-test-locals-spec.html')
    locals(@Res() res: Response): unknown {
      res.locals.myVariable = 'my-variable';

      return {
        name: 'Routing-controllers',
      };
    }

    @Get('/async-iterable')
    @Render('render-test-spec.html')
    asyncIterable(): unknown {
      return {
        name: 'Routing-controllers',
        async *[Symbol.asyncIterator]() {
          yield await later('a value');
        },
      };
    }

    // The engine of .txt files below renders every template as an empty page.
    @Get('/empty')
    @Render('sample-text-file.txt')
    empty(): unknown {
      return {};
    }
  }

  const server = serve(() => {
    const resourcePath = join(__dirname, '../resources');
    const app = createExpressServer({ controllers: [RenderController], responseValidation: true });
    app.engine('html', mustacheExpress());
    app.engine('txt', (_path: string, _options: object, callback: (error: Error | null, html?: string) => void) => {
      callback(null, '');
    });
    app.set('view engine', 'html');
    app.set('views', resourcePath);
    app.use(express.static(resourcePath));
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

  it('does not validate the variables of a template as a response', async () => {
    const response = await fetch(`${server.url}/described`);
    expect([response.status, response.headers.get('content-type')]).toEqual([200, 'text/html; charset=utf-8']);
  });

  it('answers a template that cannot be rendered as a fault of the server', async () => {
    expect((await fetch(`${server.url}/missing-template`)).status).toBe(500);
  });

  it('renders a template with the locals only when the result is not an object', async () => {
    const response = await fetch(`${server.url}/no-variables`);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('my-variable');
    expect(html).not.toContain('Routing-controllers');
  });

  it('gives the fields of an async iterable to the template, as those of any object', async () => {
    expect(await (await fetch(`${server.url}/async-iterable`)).text()).toContain('Routing-controllers');
  });

  it('sends a template that renders nothing as an empty page, rather than leaving the request open', async () => {
    const response = await fetch(`${server.url}/empty`, { signal: AbortSignal.timeout(5000) });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('');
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
