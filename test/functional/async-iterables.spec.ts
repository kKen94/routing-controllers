import { Readable } from 'node:stream';
import { Exclude, Expose } from '@kken94/class-transformer';
import type { NextFunction, Request, Response as ExpressResponse } from 'express';
import type { Context, Next } from 'koa';
import { ContentType } from '../../src/decorators/content-type.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { Header } from '../../src/decorators/header.decorator';
import { HttpCode } from '../../src/decorators/http-code.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Redirect } from '../../src/decorators/redirect.decorator';
import { ResponseClassTransformOptions } from '../../src/decorators/response-class-transform-options.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import { UseInterceptor } from '../../src/decorators/use-interceptor.decorator';
import type { ErrorFormatter } from '../../src/index';
import { createExpressServer } from '../../src/express';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { later } from '../utilities/requests';

// An action that returns an async iterable, such as an `async *` method, sends its values one at a time, in the format
// of the media type of its response. Two files go with this one: stream-lifecycle.spec.ts has when the values are read
// and what ends them, and server-sent-events.spec.ts the events.

/** An async iterable with data of its own, as the page of the client of an API, whose iterator gives every page. */
class Page implements AsyncIterable<unknown> {
  readonly data = [{ id: 1 }];
  readonly next = 'two';

  async *[Symbol.asyncIterator](): AsyncGenerator<unknown> {
    yield* this.data;
    yield await later({ id: 2 });
  }
}

/** The query of an ORM: an async iterable of the rows, and a thenable of their list. */
class Query extends Page {
  then(resolve: (rows: unknown[]) => void): void {
    resolve([{ id: 1 }, { id: 2 }, { id: 3 }]);
  }
}

function* numbers(): Generator<number> {
  yield 1;
  yield 2;
}

async function* doubled(values: AsyncIterable<number>): AsyncGenerator<number> {
  for await (const value of values) yield value * 2;
}

/** A web stream of the given chunks. */
function webStream(...chunks: unknown[]): ReadableStream<unknown> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

describe.each(drivers)('the results that go out value by value on %s', (_driver, create) => {
  @JsonController('/values')
  class ValueController {
    @Get('/generator')
    async *generator(): AsyncGenerator<unknown> {
      yield { id: 1 };
      yield await later({ id: 2 });
    }

    @Get('/object-stream')
    objectStream(): Readable {
      return Readable.from([{ id: 1 }, { id: 2 }]);
    }

    @Get('/web-stream')
    webStream(): ReadableStream<unknown> {
      return webStream({ id: 1 }, { id: 2 });
    }

    @Get('/page')
    page(): Page {
      return new Page();
    }

    @Get('/page-data')
    pageData(): unknown {
      return new Page().data;
    }

    @Get('/page-copy')
    pageCopy(): unknown {
      return { ...new Page() };
    }

    @Get('/query')
    query(): unknown {
      return new Query();
    }

    @Get('/inside')
    inside(): unknown {
      return { posts: this.generator() };
    }

    @Get('/set')
    set(): unknown {
      return new Set([1, 2]);
    }

    @Get('/sync-generator')
    syncGenerator(): unknown {
      return numbers();
    }

    @Get('/spread')
    spread(): unknown {
      return [...numbers()];
    }

    @Get('/wrapped')
    @UseInterceptor((_action, result) => doubled(result as AsyncIterable<number>))
    async *wrapped(): AsyncGenerator<number> {
      yield 1;
      yield await later(2);
    }

    @Get('/redirect')
    @Redirect('/posts/:next')
    redirect(): Page {
      return new Page();
    }
  }

  const server = serve(() => create({ controllers: [ValueController] }));

  it.each([
    ['an async generator', 'generator'],
    ['a Node.js stream in object mode', 'object-stream'],
    ['a web stream of objects', 'web-stream'],
    ['an object with data of its own that is an async iterable', 'page'],
  ])('sends the values of %s as a JSON list, whose length is not known when it starts', async (_kind, path) => {
    const response = await fetch(`${server.url}/values/${path}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('content-length')).toBeNull();
    expect(response.headers.get('etag')).toBeNull();
    expect(await response.text()).toBe('[{"id":1},{"id":2}]');
  });

  it.each([
    ['the data of an async iterable', 'page-data', '[{"id":1}]'],
    ['a copy of an async iterable', 'page-copy', '{"data":[{"id":1}],"next":"two"}'],
    ['the list of a thenable that is also an async iterable', 'query', '[{"id":1},{"id":2},{"id":3}]'],
    ['an object with an async iterable inside', 'inside', '{"posts":{}}'],
    ['a Set', 'set', '[1,2]'],
    ['a sync generator', 'sync-generator', '{}'],
    ['the list of a sync generator', 'spread', '[1,2]'],
  ])('sends %s in one piece', async (_kind, path, body) => {
    const response = await fetch(`${server.url}/values/${path}`);
    expect(response.headers.get('content-length')).toBe(String(body.length));
    expect(await response.text()).toBe(body);
  });

  it('gives the iterable to the interceptors, which can wrap it in another', async () => {
    expect(await (await fetch(`${server.url}/values/wrapped`)).text()).toBe('[2,4]');
  });

  it('fills the URL of a redirect with the fields of an async iterable, as with those of any object', async () => {
    const response = await fetch(`${server.url}/values/redirect`, { redirect: 'manual' });
    expect([response.status, response.headers.get('location')]).toEqual([302, '/posts/two']);
  });
});

describe.each(drivers)('the format of the values on %s', (driver, create) => {
  const failures: unknown[] = [];
  const errorFormatter: ErrorFormatter = (error, _action, response) => {
    failures.push(error);
    return response;
  };

  /** A middleware before the action that sets the type of the response, as each framework does it. */
  const csvByMiddleware =
    driver === 'express'
      ? (_request: Request, response: ExpressResponse, next: NextFunction) => {
          response.type('text/csv');
          next();
        }
      : (context: Context, next: Next) => {
          context.type = 'text/csv';
          return next();
        };

  async function* values(...given: unknown[]): AsyncGenerator<unknown> {
    for (const value of given) yield await later(value);
  }

  class Post {
    id: number;

    @Exclude()
    draft = 'secret';

    @Expose({ name: 'headline', groups: ['full'] })
    title = 'A title';

    constructor(id: number) {
      this.id = id;
    }

    // An instance that is an async iterable itself, which as a value is an object like any other.
    [Symbol.asyncIterator](): AsyncIterator<unknown> {
      return values(this.draft);
    }
  }

  @JsonController('/json')
  class JsonValueController {
    @Get('/none')
    none(): AsyncIterable<unknown> {
      return values();
    }

    @Get('/left-out')
    leftOut(): AsyncIterable<unknown> {
      return values(undefined, () => 'a function', null, 'text', '', 1, [true]);
    }

    @Get('/vendor')
    @ContentType('application/vnd.api+json')
    vendor(): AsyncIterable<unknown> {
      return values(1, 2);
    }

    @Get('/short')
    @ContentType('json')
    short(): AsyncIterable<unknown> {
      return values(1, 2);
    }

    @Get('/upper-case')
    @ContentType('Application/JSON')
    upperCase(): AsyncIterable<unknown> {
      return values(1, 2);
    }

    @Get('/x-ndjson')
    @ContentType('application/x-ndjson')
    xNdjson(): AsyncIterable<unknown> {
      return values({ id: 1 }, 'two\nlines', undefined);
    }

    @Get('/ndjson')
    @Header('Content-Type', 'application/ndjson ; charset=utf-8')
    ndjson(): AsyncIterable<unknown> {
      return values({ id: 1 }, 'two\nlines', undefined);
    }

    @Get('/jsonl')
    @Header('content-type', 'application/jsonl')
    jsonl(): AsyncIterable<unknown> {
      return values({ id: 1 }, 'two\nlines', undefined);
    }

    @Get('/no-lines')
    @ContentType('application/x-ndjson')
    noLines(): AsyncIterable<unknown> {
      return values();
    }

    @Get('/csv')
    @ContentType('text/csv')
    csv(): AsyncIterable<unknown> {
      return values('name,city\n', '', 'Zoë,Zürich\n');
    }

    @Get('/csv-by-middleware')
    @UseBefore(csvByMiddleware)
    csvByMiddleware(): AsyncIterable<unknown> {
      return values('name,city\n', 'Zoë,Zürich\n');
    }

    @Get('/lines-over-csv')
    @UseBefore(csvByMiddleware)
    @ContentType('application/x-ndjson')
    linesOverCsv(): AsyncIterable<unknown> {
      return values(1, 2);
    }

    @Get('/no-csv')
    @ContentType('text/csv')
    noCsv(): AsyncIterable<unknown> {
      return values('', '');
    }

    @Get('/bytes')
    @ContentType('image/png')
    bytes(): AsyncIterable<unknown> {
      return values(
        Buffer.from([1, 2]),
        new Uint8Array(),
        new Uint8Array([3, 4]),
        new Uint8Array([0, 5, 6, 0]).subarray(1, 3),
        new Uint16Array(new Uint8Array([7, 8]).buffer),
        new DataView(new Uint8Array([9, 10, 11]).buffer, 1, 1),
      );
    }

    @Get('/objects-as-csv')
    @ContentType('text/csv')
    objectsAsCsv(): AsyncIterable<unknown> {
      return values({ name: 'Zoë' });
    }

    @Get('/instances')
    instances(): AsyncIterable<unknown> {
      return values(new Post(1), new Post(2));
    }

    @Get('/instance-lines')
    @ContentType('application/x-ndjson')
    instanceLines(): AsyncIterable<unknown> {
      return values(new Post(1), new Post(2));
    }

    @Get('/instance-options')
    @ResponseClassTransformOptions({ groups: ['full'] })
    instanceOptions(): AsyncIterable<unknown> {
      return values(new Post(1), new Post(2));
    }

    @Get('/untransformed', { transformResponse: false })
    untransformed(): AsyncIterable<unknown> {
      return values(new Post(1), new Post(2));
    }

    @Get('/headers')
    @HttpCode(202)
    @Header('X-Total', '2')
    headers(): AsyncIterable<unknown> {
      return values(1, 2);
    }
  }

  @JsonController('/streams')
  class StreamController {
    @Get('/strings')
    strings(): Readable {
      return Readable.from(['a,b\n', 'c,d\n']);
    }

    @Get('/web-strings')
    webStrings(): ReadableStream<unknown> {
      return webStream('a,b\n', 'c,d\n');
    }

    @Get('/fetched')
    @ContentType('text/csv')
    fetched(): ReadableStream<Uint8Array> | null {
      return new Response('a,b\nc,d\n').body;
    }

    @Get('/web-bytes')
    webBytes(): ReadableStream<unknown> {
      return webStream(new TextEncoder().encode('a,b\n'), Buffer.from('c,d\n'));
    }

    @Get('/json-text')
    @ContentType('application/json')
    jsonText(): Readable {
      return Readable.from(['{"id":', '1}']);
    }

    @Get('/mixed')
    mixed(): Readable {
      return Readable.from(['a,b\n', { id: 1 }]);
    }

    @Get('/none')
    none(): ReadableStream<unknown> {
      return webStream();
    }

    @Get('/no-bytes')
    @ContentType('application/octet-stream')
    noBytes(): ReadableStream<unknown> {
      return webStream();
    }

    @Get('/strings-after-an-object')
    stringsAfterAnObject(): Readable {
      return Readable.from([{ id: 1 }, 'a', 'b']);
    }

    // Only the first value of a stream tells what it holds: a generator says it with its media type.
    @Get('/generated-strings')
    generatedStrings(): AsyncIterable<unknown> {
      return values('a', 'b');
    }
  }

  @Controller('/plain')
  class PlainController {
    @Get('/bytes')
    bytes(): AsyncIterable<unknown> {
      return values('a', Buffer.from('b'));
    }

    @Get('/objects')
    objects(): AsyncIterable<unknown> {
      return values({ id: 1 });
    }

    @Get('/json')
    @Header('content-type', 'application/json')
    json(): AsyncIterable<unknown> {
      return values({ id: 1 });
    }
  }

  const server = serve(() =>
    create({ controllers: [JsonValueController, StreamController, PlainController], errorFormatter }),
  );

  beforeEach(() => {
    failures.length = 0;
  });

  async function sent(path: string): Promise<[status: number, contentType: string | null, body: string]> {
    const response = await fetch(`${server.url}${path}`);
    return [response.status, response.headers.get('content-type'), await response.text()];
  }

  const JSON_TYPE = 'application/json; charset=utf-8';
  const CSV_TYPE = 'text/csv; charset=utf-8';

  it('is a JSON list for a JSON type, whatever its case and its suffix', async () => {
    expect(await sent('/json/vendor')).toEqual([200, expect.stringMatching(/^application\/vnd\.api\+json/), '[1,2]']);
    expect(await sent('/json/short')).toEqual([200, JSON_TYPE, '[1,2]']);
    expect(await sent('/json/upper-case')).toEqual([200, expect.stringMatching(/^application\/json/i), '[1,2]']);
    expect(await sent('/plain/json')).toEqual([200, JSON_TYPE, '[{"id":1}]']);
  });

  it('is an empty list without a value, and null for a value that JSON leaves out', async () => {
    expect(await sent('/json/none')).toEqual([200, JSON_TYPE, '[]']);
    expect(await sent('/json/left-out')).toEqual([200, JSON_TYPE, '[null,null,null,"text","",1,[true]]']);
  });

  it.each(['x-ndjson', 'ndjson', 'jsonl'])('is a JSON text on each line for application/%s', async path => {
    expect(await sent(`/json/${path}`)).toEqual([
      200,
      expect.stringContaining(`application/${path}`),
      '{"id":1}\n"two\\nlines"\nnull\n',
    ]);
  });

  it('is the strings in UTF-8 and the bytes one after the other for another type', async () => {
    expect(await sent('/json/csv')).toEqual([200, CSV_TYPE, 'name,city\nZoë,Zürich\n']);
    expect(await sent('/plain/bytes')).toEqual([200, 'application/octet-stream', 'ab']);
    const image = await fetch(`${server.url}/json/bytes`);
    expect(image.headers.get('content-type')).toBe('image/png');
    expect([...new Uint8Array(await image.arrayBuffer())]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 10]);
  });

  it('is that of the type that a middleware set, when the action gives none', async () => {
    expect(await sent('/json/csv-by-middleware')).toEqual([200, CSV_TYPE, 'name,city\nZoë,Zürich\n']);
    expect(await sent('/json/lines-over-csv')).toEqual([200, expect.stringContaining('x-ndjson'), '1\n2\n']);
  });

  it.each(['/json/no-lines', '/json/no-csv', '/streams/no-bytes'])('is an empty body for %s', async path => {
    expect(await sent(path)).toEqual([200, expect.any(String), '']);
  });

  it.each([
    ['/json/objects-as-csv', 'JsonValueController.objectsAsCsv'],
    ['/plain/objects', 'PlainController.objects'],
  ])('refuses an object for %s, which is no JSON', async (path, action) => {
    expect((await sent(path))[0]).toBe(500);
    expect(failures).toEqual([
      new TypeError(
        `${action}: the values of an async iterable must be strings or bytes, not an object, unless the action ` +
          'answers JSON, NDJSON or events.',
      ),
    ]);
  });

  it.each(['/streams/strings', '/streams/web-strings', '/streams/web-bytes'])(
    'is the one that a stream already has, for %s',
    async path => {
      expect(await sent(path)).toEqual([200, 'application/octet-stream', 'a,b\nc,d\n']);
    },
  );

  it('keeps the type of the action for a stream that is already written', async () => {
    expect(await sent('/streams/fetched')).toEqual([200, CSV_TYPE, 'a,b\nc,d\n']);
    expect(await sent('/streams/json-text')).toEqual([200, JSON_TYPE, '{"id":1}']);
  });

  it('is a JSON list for an empty stream of a JSON action, and for strings that do not come first', async () => {
    expect(await sent('/streams/none')).toEqual([200, JSON_TYPE, '[]']);
    expect(await sent('/streams/strings-after-an-object')).toEqual([200, JSON_TYPE, '[{"id":1},"a","b"]']);
  });

  it('is a JSON list for the strings of a generator', async () => {
    expect(await sent('/streams/generated-strings')).toEqual([200, JSON_TYPE, '["a","b"]']);
  });

  it('gives each value to class-transformer, with the options of the action', async () => {
    expect((await sent('/json/instances'))[2]).toBe('[{"id":1},{"id":2}]');
    expect((await sent('/json/instance-lines'))[2]).toBe('{"id":1}\n{"id":2}\n');
    expect((await sent('/json/instance-options'))[2]).toBe(
      '[{"id":1,"headline":"A title"},{"id":2,"headline":"A title"}]',
    );
    expect((await sent('/json/untransformed'))[2]).toBe(
      '[{"id":1,"draft":"secret","title":"A title"},{"id":2,"draft":"secret","title":"A title"}]',
    );
  });

  it('comes with the status and the headers of the action', async () => {
    const response = await fetch(`${server.url}/json/headers`);
    expect([response.status, response.headers.get('x-total'), await response.text()]).toEqual([202, '2', '[1,2]']);
  });
});

describe('the JSON settings of an Express application', () => {
  const post = { id: 1, title: '<b>&</b>', draft: 'secret' };

  @JsonController('/posts')
  class PostController {
    @Get('/list')
    list(): unknown {
      return [post, post.title, undefined];
    }

    @Get('/values')
    async *values(): AsyncGenerator<unknown> {
      yield post;
      yield await later(post.title);
      yield undefined;
    }

    @Get('/titles')
    async *titles(): AsyncGenerator<unknown> {
      yield await later(post.title);
    }

    @Get('/lines')
    @ContentType('application/x-ndjson')
    lines(): AsyncIterable<unknown> {
      return this.values();
    }

    @Get('/events')
    @ContentType('text/event-stream')
    async *events(): AsyncGenerator<unknown> {
      yield await later({ data: post });
    }
  }

  const server = serve(() => {
    const app = createExpressServer({ controllers: [PostController] });
    app.set('json replacer', (key: string, value: unknown) => (key === 'draft' ? undefined : value));
    app.set('json escape', true);
    app.set('json spaces', 2);
    return app;
  });
  const serverWithoutThem = serve(() => createExpressServer({ controllers: [PostController] }));

  it('hold for each value, each line and the data of each event, but for the spaces, which would break a line', async () => {
    const [list, ...streams] = await Promise.all(
      ['list', 'values', 'lines', 'events'].map(async path => (await fetch(`${server.url}/posts/${path}`)).text()),
    );
    const title = String.raw`"\u003cb\u003e\u0026\u003c/b\u003e"`;
    expect(list?.replaceAll(/\s/g, '')).toBe(`[{"id":1,"title":${title}},${title},null]`);
    expect(streams).toEqual([
      `[{"id":1,"title":${title}},${title},null]`,
      `{"id":1,"title":${title}}\n${title}\nnull\n`,
      `data: {"id":1,"title":${title}}\n\n`,
    ]);
  });

  it('change nothing in an application that does not have them', async () => {
    const response = await fetch(`${serverWithoutThem.url}/posts/titles`);
    expect(await response.text()).toBe('["<b>&</b>"]');
  });
});
