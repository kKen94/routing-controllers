import { IsInt } from '@kken94/class-validator';
import express from 'express';
import type { Context, Next } from 'koa';
import multer from 'multer';
import { All } from '../../src/decorators/all.decorator';
import { Body } from '../../src/decorators/body.decorator';
import { BodyParam } from '../../src/decorators/body-param.decorator';
import { ContentType } from '../../src/decorators/content-type.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Method } from '../../src/decorators/method.decorator';
import { Middleware } from '../../src/decorators/middleware.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { UploadedFile } from '../../src/decorators/uploaded-file.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import type { AnyClass } from '../../src/index';
import { useExpressServer } from '../../src/express';
import { createKoaServer } from '../../src/koa';
import type { KoaMiddlewareInterface } from '../../src/koa';
import { drivers, uploadDrivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';
import { PROBLEM_JSON, problem } from '../utilities/problems';

// A JSON action takes JSON bodies only, on both drivers: a body of another media type, such as the form that any page
// can post to the server with the cookies of its user, is answered with a 415 rather than taken for no body, or
// parsed. A request without a body is not concerned, and forms are opt-in.

interface NameBody {
  name?: string;
}

const UNSUPPORTED = problem(415, 'UnsupportedMediaTypeError', 'The media type of the request body is not supported.');

/**
 * A JSON action that takes forms, as each driver lets it: Koa through the options of the body, Express through a
 * middleware that parses them.
 */
function formController(driver: 'express' | 'koa'): AnyClass {
  if (driver === 'koa') {
    @JsonController('/forms')
    class KoaFormController {
      @Post('/')
      post(@Body({ options: { enableTypes: ['json', 'form'] } }) body: NameBody): unknown {
        return { name: body.name };
      }
    }
    return KoaFormController;
  }

  @JsonController('/forms')
  class ExpressFormController {
    @Post('/')
    @UseBefore(express.urlencoded({ extended: false }))
    post(@Body() body: NameBody): unknown {
      return { name: body.name };
    }
  }
  return ExpressFormController;
}

describe.each(uploadDrivers)('the media type of a body on %s', (driver, create) => {
  @JsonController('/json')
  class JsonBodyController {
    @Post('/body')
    body(@Body() body: NameBody): unknown {
      return { name: body.name ?? null };
    }

    @Post('/body-param')
    bodyParam(@BodyParam('name') name: string): unknown {
      return { name: name ?? null };
    }

    @Post('/no-body')
    noBody(): unknown {
      return { done: true };
    }

    @Post('/upload')
    upload(@UploadedFile('file') file: { originalname: string }, @Body() body: NameBody): unknown {
      return { file: file.originalname, name: body.name };
    }
  }

  @Controller('/html')
  class HtmlController {
    @Post('/body')
    body(@Body() body: unknown): string {
      return typeof body;
    }
  }

  const server = serve(() =>
    create({ controllers: [JsonBodyController, HtmlController, formController(driver)], development: false }),
  );

  function post(path: string, init: RequestInit): Promise<Response> {
    return fetch(`${server.url}${path}`, { method: 'POST', ...init });
  }

  it.each([
    ['a form', { body: new URLSearchParams({ name: 'Ada' }) }],
    ['a text', { headers: { 'content-type': 'text/plain' }, body: 'Ada' }],
    ['a JSON text without its media type', { headers: { 'content-type': '' }, body: '{"name":"Ada"}' }],
  ])('answers %s sent to a JSON action that reads the body with a 415', async (_label, init) => {
    for (const path of ['/json/body', '/json/body-param']) {
      const response = await post(path, init);
      expect(response.status).toBe(415);
      expect(response.headers.get('content-type')).toBe(PROBLEM_JSON);
      expect(await response.json()).toEqual(UNSUPPORTED);
    }
  });

  it('answers a form sent in chunks, without a length, with a 415', async () => {
    const chunks = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('name=Ada'));
        controller.close();
      },
    });
    // Node.js sends a stream as chunks, with Transfer-Encoding and no Content-Length.
    const init = { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: chunks, duplex: 'half' };

    const response = await post('/json/body', init as RequestInit);

    expect(response.status).toBe(415);
    expect(await response.json()).toEqual(UNSUPPORTED);
  });

  it.each([
    'application/json',
    'application/json-patch+json',
    'application/vnd.api+json',
    'application/csp-report',
    'application/reports+json',
    'application/scim+json',
  ])('takes a JSON body of the media type %s', async type => {
    const response = await post('/json/body', { headers: { 'content-type': type }, body: '{"name":"Ada"}' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: 'Ada' });
  });

  it.each(['application/merge-patch+json', 'application/problem+json', 'text/json'])(
    'answers a body of the media type %s, which neither parser takes as JSON, with a 415',
    async type => {
      const response = await post('/json/body', { headers: { 'content-type': type }, body: '{"name":"Ada"}' });

      expect(response.status).toBe(415);
      expect(await response.json()).toEqual(UNSUPPORTED);
    },
  );

  it('takes a JSON body, and a request without a body', async () => {
    expect(await (await post('/json/body', jsonRequest({ name: 'Ada' }))).json()).toEqual({ name: 'Ada' });
    expect(await (await post('/json/body-param', jsonRequest({ name: 'Ada' }))).json()).toEqual({ name: 'Ada' });
    const bodiless = await post('/json/body-param', {});
    expect(bodiless.status).toBe(200);
    expect(await bodiless.json()).toEqual({ name: null });
  });

  it('leaves the actions that do not read the body, and those that are not JSON, as they were', async () => {
    const form = { body: new URLSearchParams({ name: 'Ada' }) };

    expect(await (await post('/json/no-body', form)).json()).toEqual({ done: true });
    expect((await post('/html/body', form)).status).toBe(200);
  });

  it('takes the multipart body of an action with uploads', async () => {
    const body = new FormData();
    body.append('file', new Blob(['hello']), 'hello.txt');
    body.append('name', 'Ada');

    const response = await post('/json/upload', { body });

    expect(await response.json()).toEqual({ file: 'hello.txt', name: 'Ada' });
  });

  it('takes forms where the action opts in', async () => {
    const response = await post('/forms', { body: new URLSearchParams({ name: 'Ada' }) });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: 'Ada' });
  });
});

// The body parsers read the body of a request whatever its method, as `@Method()` and `@All()` take methods such as
// REPORT, SEARCH or PROPFIND, whose bodies are JSON too.
describe.each(drivers)('the JSON body of a request of any method on %s', (_driver, create) => {
  @JsonController('/methods')
  class MethodsController {
    @Method('report', '/report')
    report(@Body() body: NameBody): unknown {
      return { name: body.name ?? null };
    }

    @Method('search', '/search')
    search(@Body() body: NameBody): unknown {
      return { name: body.name ?? null };
    }

    @All('/all')
    all(@BodyParam('name') name: string): unknown {
      return { name: name ?? null };
    }
  }

  const server = serve(() => create({ controllers: [MethodsController] }));

  it.each([
    ['REPORT', '/methods/report'],
    ['SEARCH', '/methods/search'],
    ['PROPFIND', '/methods/all'],
    ['MERGE', '/methods/all'],
    ['DELETE', '/methods/all'],
    ['POST', '/methods/all'],
  ])('reaches the action for %s %s', async (method, path) => {
    const response = await fetch(`${server.url}${path}`, jsonRequest({ name: 'Ada' }, method));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: 'Ada' });
  });
});

// A @ContentType() describes the response of an action: the action of a JSON controller that answers a CSV file still
// takes a JSON body, refuses the others, and answers its errors as problem details.
describe.each(drivers)('an action of a JSON controller whose response is not JSON on %s', (_driver, create) => {
  class ExportFilter {
    @IsInt()
    year: number;
  }

  @JsonController('/exports')
  class ExportController {
    @Post('/')
    @ContentType('text/csv')
    export(@Body() filter: ExportFilter): string {
      return `year\n${String(filter.year)}`;
    }
  }

  const server = serve(() => create({ controllers: [ExportController] }));

  it('reads a JSON body', async () => {
    const response = await fetch(`${server.url}/exports`, jsonRequest({ year: 2026 }));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(await response.text()).toBe('year\n2026');
  });

  it('refuses another body with a 415', async () => {
    const response = await fetch(`${server.url}/exports`, {
      method: 'POST',
      body: new URLSearchParams({ year: '2026' }),
    });
    expect([response.status, response.headers.get('content-type')]).toEqual([415, PROBLEM_JSON]);
    expect(await response.json()).toEqual(UNSUPPORTED);
  });

  it('answers a body that is not valid with the problem details of its errors', async () => {
    const response = await fetch(`${server.url}/exports`, jsonRequest({ year: 'now' }));
    expect([response.status, response.headers.get('content-type')]).toEqual([400, PROBLEM_JSON]);
    expect(await response.json()).toMatchObject({
      name: 'ParamValidationError',
      errors: [{ property: 'year', constraints: { isInt: expect.any(String) as string } }],
    });
  });
});

describe('a JSON action of an Express application that parses forms itself', () => {
  @JsonController('/parsed')
  class ParsedController {
    @Post('/')
    post(@Body() body: NameBody): unknown {
      return { name: body.name };
    }
  }

  const server = serve(() => {
    const app = express();
    app.use(express.urlencoded({ extended: false }));
    return useExpressServer(app, { controllers: [ParsedController], multer });
  });

  it('receives the form, which the application read', async () => {
    const response = await fetch(`${server.url}/parsed`, {
      method: 'POST',
      body: new URLSearchParams({ name: 'Ada' }),
    });

    expect(await response.json()).toEqual({ name: 'Ada' });
  });
});

describe('a body that a middleware of a Koa application keeps from being parsed', () => {
  // @koa/bodyparser leaves the body of a request alone when a middleware sets `disableBodyParser` on its context.
  @Middleware({ type: 'before' })
  class DisablingMiddleware implements KoaMiddlewareInterface {
    use(context: Context, next: Next): Promise<unknown> {
      Object.assign(context, { disableBodyParser: true });
      return next();
    }
  }

  @JsonController('/unparsed')
  class UnparsedController {
    @Post('/')
    post(@Body() body: NameBody): unknown {
      return { body };
    }
  }

  const server = serve(() =>
    createKoaServer({ controllers: [UnparsedController], middlewares: [DisablingMiddleware] }),
  );

  it('gives @Body() an empty object for a request without a body, and refuses a body that nothing read', async () => {
    const response = await fetch(`${server.url}/unparsed`, { method: 'POST' });
    expect(await response.json()).toEqual({ body: {} });
    const unread = await fetch(`${server.url}/unparsed`, jsonRequest({ name: 'Ada' }));
    expect([unread.status, await unread.json()]).toEqual([415, UNSUPPORTED]);
  });
});
