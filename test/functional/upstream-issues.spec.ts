import { IsEnum, IsOptional, IsString } from '@kken94/class-validator';
import koaCors from '@koa/cors';
import koaMulter from '@koa/multer';
import cors from 'cors';
import express from 'express';
import Koa from 'koa';
import type { Response as KoaResponse } from 'koa';
import multer from 'multer';
import { Body } from '../../src/decorators/body.decorator';
import { createParamDecorator } from '../../src/decorators/create-param-decorator.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { QueryParam } from '../../src/decorators/query-param.decorator';
import { QueryParams } from '../../src/decorators/query-params.decorator';
import { Redirect } from '../../src/decorators/redirect.decorator';
import { Res } from '../../src/decorators/res.decorator';
import { UploadedFiles } from '../../src/decorators/uploaded-files.decorator';
import { UseInterceptor } from '../../src/decorators/use-interceptor.decorator';
import { createExpressServer, useExpressServer } from '../../src/express';
import { createKoaServer, useKoaServer } from '../../src/koa';
import type { RoutingControllersOptions } from '../../src/index';
import type { Listenable } from '../utilities/listen';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';
import { problem } from '../utilities/problems';

// Issues of typestack/routing-controllers, checked on both drivers of this version.

// The enums of #527, written as constant objects and their types, since erasableSyntaxOnly allows no enum. A parameter
// of one of these types records the type that an enum of the same values records: String for the labels, Number for
// the levels.
const LabelType = {
  Sent: 'Sent',
  Inbox: 'Inbox',
} as const;
type LabelType = (typeof LabelType)[keyof typeof LabelType];

const Level = {
  Low: 1,
  High: 2,
} as const;
type Level = (typeof Level)[keyof typeof Level];

class LabelQuery {
  @IsEnum(LabelType)
  label!: LabelType;
}

class BaseModel {
  @IsString()
  name!: string;
}

class BaseQuery<T extends BaseModel = BaseModel> {
  @IsString()
  @IsOptional()
  sortBy?: keyof T;
}

interface UploadedFileInfo {
  originalname: string;
}

const BodyName = createParamDecorator({
  value: action => (action.request as { body?: { name?: unknown } }).body?.name,
});

@JsonController('/issues')
class IssueController {
  @Get('/users/:id')
  user(@Param('id') id: number): unknown {
    return { id, type: typeof id };
  }

  @Get('/first')
  @Get('/second')
  either(): unknown {
    return { either: true };
  }

  @Get('/label')
  label(@QueryParam('label') label: LabelType): unknown {
    return { label };
  }

  @Get('/level')
  level(@QueryParam('level') level: Level): unknown {
    return { level, type: typeof level };
  }

  @Get('/labels')
  labels(@QueryParams() query: LabelQuery): unknown {
    return { label: query.label };
  }

  @Get('/sorted')
  sorted(@QueryParams() { sortBy = 'name' }: BaseQuery): unknown {
    return { sortBy };
  }

  @Get('/any-query')
  anyQuery(@QueryParams() query: any): unknown {
    return { type: (query as Record<string, unknown>).type };
  }

  @Post('/body-name')
  bodyName(@BodyName name: unknown): unknown {
    return { name: name ?? null };
  }

  @Post('/body-name-with-body')
  bodyNameWithBody(@BodyName name: unknown, @Body({ validate: false }) body: unknown): unknown {
    return { name: name ?? null, body };
  }

  @Get('/redirect')
  @Redirect('https://github.com/:owner/:repo')
  @UseInterceptor((_action, content: unknown) => ({ message: 'ok', payload: content }))
  redirect(): unknown {
    return { owner: 'pleerock', repo: 'routing-controllers' };
  }

  @Get('/redirect-query')
  @Redirect('https://some.where/?:id')
  redirectQuery(): unknown {
    return { id: 7 };
  }

  @Post('/files')
  files(@UploadedFiles('files') files: UploadedFileInfo[]): unknown {
    return { files: files.map(file => file.originalname) };
  }

  @Post('/two-fields')
  twoFields(
    @UploadedFiles('picFile') pictures: UploadedFileInfo[],
    @UploadedFiles('thumbUrl') thumbnails: UploadedFileInfo[],
  ): unknown {
    return { pictures: pictures.length, thumbnails: thumbnails.length };
  }
}

@JsonController('/koa-response')
class KoaResponseController {
  @Get('/')
  process(@Res() response: KoaResponse): KoaResponse {
    response.status = 202;
    response.body = { some: 'response' };
    return response;
  }
}

@JsonController('/test')
class ChainController {
  @Get('/fixed')
  fixed(): unknown {
    return { route: 'fixed' };
  }

  @Get('/:path')
  path(@Param('path') path: string): unknown {
    return { route: path };
  }
}

function withTrailingMiddleware(driver: string, options: RoutingControllersOptions, calls: string[]): Listenable {
  if (driver === 'express') {
    const app = express();
    useExpressServer(app, options);
    app.use((request, _response, next) => {
      calls.push(request.path);
      next();
    });
    return app;
  }
  const app = new Koa();
  useKoaServer(app, options);
  app.use((context, next) => {
    calls.push(context.path);
    return next();
  });
  return app;
}

const cases = [
  ['express', (options: RoutingControllersOptions) => createExpressServer({ ...options, cors: cors(), multer })],
  ['koa', (options: RoutingControllersOptions) => createKoaServer({ ...options, cors: koaCors(), multer: koaMulter })],
] as const;

function form(fields: [field: string, name: string][]): FormData {
  const body = new FormData();
  for (const [field, name] of fields) body.append(field, new Blob(['content']), name);
  return body;
}

describe.each(cases)('upstream issues on %s', (driver, create) => {
  const server = serve(() => create({ controllers: [IssueController] }));

  it('#114: answers HEAD on a GET route, without a body', async () => {
    const response = await fetch(`${server.url}/issues/users/1`, { method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.text()).toBe('');
  });

  it('#388: answers a CORS preflight through the cors option', async () => {
    const response = await fetch(`${server.url}/issues/users/1`, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://app.example',
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'authorization',
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('#1345: serves one method on the routes of two decorators', async () => {
    for (const path of ['first', 'second']) {
      const response = await fetch(`${server.url}/issues/${path}`);
      expect(await response.json()).toEqual({ either: true });
    }
  });

  it('#1157: converts a route parameter to its declared type', async () => {
    const response = await fetch(`${server.url}/issues/users/42`);
    expect(await response.json()).toEqual({ id: 42, type: 'number' });
  });

  it('#527: takes string and numeric enums from the query string', async () => {
    expect(await (await fetch(`${server.url}/issues/label?label=Sent`)).json()).toEqual({ label: 'Sent' });
    expect(await (await fetch(`${server.url}/issues/level?level=${Level.High}`)).json()).toEqual({
      level: Level.High,
      type: 'number',
    });
    expect(await (await fetch(`${server.url}/issues/labels?label=Inbox`)).json()).toEqual({ label: 'Inbox' });
    expect((await fetch(`${server.url}/issues/labels?label=Spam`)).status).toBe(400);
  });

  // A property that TypeScript records as Object, as it does for `keyof T`, is parsed as JSON: the README says to
  // declare such a property with a concrete type.
  it('#748: parses a generic property of a query class as JSON, as any property recorded as Object', async () => {
    const plain = await fetch(`${server.url}/issues/sorted?sortBy=name`);
    expect(plain.status).toBe(400);
    expect(await plain.json()).toEqual(
      problem(400, 'ParameterParseJsonError', 'Given parameter sortBy is invalid: its value is not valid JSON.'),
    );
    const json = await fetch(`${server.url}/issues/sorted?sortBy=${encodeURIComponent('"name"')}`);
    expect(await json.json()).toEqual({ sortBy: 'name' });
  });

  it('#924: gives @QueryParams() of any the query string', async () => {
    expect(await (await fetch(`${server.url}/issues/any-query?type=1`)).json()).toEqual({ type: '1' });
  });

  it('#133: gives a custom decorator the body of an action that reads it', async () => {
    const withBody = await fetch(`${server.url}/issues/body-name-with-body`, jsonRequest({ name: 'ada' }));
    expect(await withBody.json()).toEqual({ name: 'ada', body: { name: 'ada' } });
    // The body parser runs only for the actions that read the body, as the README says.
    const withoutBody = await fetch(`${server.url}/issues/body-name`, jsonRequest({ name: 'ada' }));
    expect(await withoutBody.json()).toEqual({ name: null });
  });

  // The interceptors run before the template is filled, so one that wraps the result hides its values: the README
  // says so.
  it('#584: fills a redirect template from the result of the interceptors', async () => {
    const response = await fetch(`${server.url}/issues/redirect`, { redirect: 'manual' });
    expect(response.status).toBe(500);
  });

  it('#533: fills a placeholder of a redirect template in the query string', async () => {
    const response = await fetch(`${server.url}/issues/redirect-query`, { redirect: 'manual' });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('https://some.where/?7');
  });

  it('#585: takes a list of files under validation', async () => {
    const response = await fetch(`${server.url}/issues/files`, {
      method: 'POST',
      body: form([
        ['files', 'a.txt'],
        ['files', 'b.txt'],
      ]),
    });
    expect(await response.json()).toEqual({ files: ['a.txt', 'b.txt'] });
  });

  it('#662: takes the files of two fields on one action', async () => {
    const response = await fetch(`${server.url}/issues/two-fields`, {
      method: 'POST',
      body: form([
        ['picFile', 'a.png'],
        ['thumbUrl', 'a-small.png'],
        ['picFile', 'b.png'],
        ['thumbUrl', 'b-small.png'],
      ]),
    });
    expect(await response.json()).toEqual({ pictures: 2, thumbnails: 2 });
  });
});

describe('upstream issues on koa only', () => {
  const server = serve(() => createKoaServer({ controllers: [KoaResponseController] }));

  it('#1206: gives @Res() the response of Koa', async () => {
    const response = await fetch(`${server.url}/koa-response`);
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ some: 'response' });
  });
});

describe.each(cases)('#1356 on %s', driver => {
  const calls: string[] = [];
  const server = serve(() => withTrailingMiddleware(driver, { controllers: [ChainController] }, calls));

  it('ends a request that an action answered, with or without route parameters', async () => {
    for (const path of ['fixed', 'path']) {
      calls.length = 0;
      const response = await fetch(`${server.url}/test/${path}`);
      expect(await response.json()).toEqual({ route: path });
      await new Promise(resolve => setImmediate(resolve));
      expect(calls).toEqual([]);
    }
  });

  it('passes a request that no action answered on to the middlewares of the application after the routes', async () => {
    calls.length = 0;
    const response = await fetch(`${server.url}/elsewhere`);
    expect(response.status).toBe(404);
    expect(calls).toEqual(['/elsewhere']);
  });
});
