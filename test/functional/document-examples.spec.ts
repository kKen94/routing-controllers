import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as classTransformer from '@kken94/class-transformer';
import * as classValidator from '@kken94/class-validator';
import * as jsonSchema from '@kken94/class-validator/json-schema';
import * as bson from 'bson';
import ts from 'typescript';
import * as root from '../../src';
import { Body, Get, JsonController, Post, QueryParams, type AnyClass } from '../../src';
import { ResponseSchema } from '../../src/openapi';
import { drivers } from '../utilities/drivers';
import { listen } from '../utilities/listen';
import { problem, SERVER_ERROR } from '../utilities/problems';
import { jsonRequest } from '../utilities/requests';

// The examples of the README on the validation, the names and the Observables, and that of the migration guide, run as
// they are written there: scripts/check-readme.mjs only compiles those of the README.

const DOCUMENTS = ['README.md', 'MIGRATION.md']
  .map(name => readFileSync(join(__dirname, '..', '..', name), 'utf8'))
  .join('\n');

/** The modules that these examples import. */
const MODULES: Record<string, unknown> = {
  '@kken94/class-transformer': classTransformer,
  '@kken94/class-validator': classValidator,
  '@kken94/class-validator/json-schema': jsonSchema,
  '@kken94/routing-controllers': root,
  bson,
};

/**
 * The only code block of the documents in a language that holds a text.
 */
function blockOf(language: string, text: string): string {
  const [, ...parts] = DOCUMENTS.split(`\n\`\`\`${language}\n`);
  const found = parts.map(part => part.slice(0, part.indexOf('\n```'))).filter(block => block.includes(text));
  if (found.length !== 1)
    throw new Error(`The documents have ${String(found.length)} ${language} blocks with ${text}.`);
  return found[0]!;
}

/**
 * The classes that an example of the documents exports.
 */
function classesOf(text: string): Record<string, AnyClass> {
  const { outputText } = ts.transpileModule(blockOf('typescript', text), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
      // As the applications that declare their fields without initializers need it.
      useDefineForClassFields: false,
    },
  });
  // An indirect eval runs in the global scope of the test, whose Array and Reflect are those of the library.
  const run = globalThis.eval(`(function (exports, require) {${outputText}\n})`) as (
    exports: object,
    load: (name: string) => unknown,
  ) => void;
  const exported = {};
  run(exported, name => MODULES[name]);
  return exported;
}

describe.each(drivers)('the examples of the documents on %s', (_driver, create) => {
  /**
   * The answer to a request of a server with one controller, whose path is /examples.
   */
  async function answerOf(
    controller: AnyClass,
    path: string,
    request?: RequestInit,
  ): Promise<{ status: number; body: any }> {
    const server = await listen(create({ controllers: [controller], responseValidation: true }));
    try {
      const response = await fetch(`${server.url}${path}`, request);
      return { status: response.status, body: await response.json() };
    } finally {
      await server.close();
    }
  }

  /** A controller that answers with what its body, of a class, holds. */
  function bodyController(cls: AnyClass): AnyClass {
    @JsonController('/examples')
    class BodyController {
      @Post('/')
      post(@Body({ type: cls }) body: object): unknown {
        return { ...body };
      }
    }
    return BodyController;
  }

  it('read the parts of a key of the query', async () => {
    const { PageQuery } = classesOf('class PageQuery');
    @JsonController('/examples')
    class QueryController {
      @Get('/')
      get(@QueryParams({ type: PageQuery! }) query: object): unknown {
        return { ...query };
      }
    }

    expect(await answerOf(QueryController, '/examples?page[size]=20&page[number]=3')).toEqual({
      status: 200,
      body: { size: 20, number: 3 },
    });
    expect((await answerOf(QueryController, '/examples?page[size]=200')).body.detail).toBe(
      'Query string is invalid: page.size (max)',
    );
  });

  it('take one of several classes', async () => {
    const { ShapeController } = classesOf('abstract class Shape');
    const post = (shape: object): Promise<{ status: number; body: any }> =>
      answerOf(ShapeController!, '/shapes', jsonRequest(shape));

    expect(await post({ kind: 'circle', radius: 2 })).toEqual({ status: 200, body: Math.PI * 4 });
    expect(await post({ kind: 'square', side: 3 })).toEqual({ status: 200, body: 9 });
    expect((await post({ kind: 'circle', radius: 0 })).body.detail).toBe(
      'Request body is invalid: radius (isPositive)',
    );
    expect((await post({ radius: 0 })).body.errors).toEqual([
      {
        property: 'kind',
        children: [],
        constraints: { isIn: 'kind must be one of the following values: circle, square' },
      },
    ]);
  });

  it('take an object whose discriminator names no class', async () => {
    const { Figure } = classesOf('abstract class Figure');
    @JsonController()
    class FigureController {
      @Post('/figures')
      add(@Body({ type: Figure }) figure: { kind: string }): unknown {
        return { class: figure.constructor.name, kind: figure.kind };
      }
    }
    const post = (figure: object): Promise<{ status: number; body: any }> =>
      answerOf(FigureController, '/figures', jsonRequest(figure));

    expect((await post({ kind: 'hexagon' })).body).toEqual({ class: 'OtherFigure', kind: 'hexagon' });
    expect((await post({ kind: 'disc', radius: 1 })).body).toEqual({ class: 'Disc', kind: 'disc' });
    expect((await post({})).body.detail).toBe('Request body is invalid: kind (isString)');
  });

  it('send the values of an Observable, whose subscription ends with the response', async () => {
    const { valuesOf } = classesOf('function valuesOf') as unknown as { valuesOf: (observable: unknown) => unknown };
    let subscribers = 0;
    const observableOf = (end: 'complete' | 'error'): object => ({
      subscribe: (observer: Record<string, (value?: unknown) => void>) => {
        subscribers += 1;
        observer.next!({ id: 1 });
        observer.next!({ id: 2 });
        setImmediate(() => observer[end]!(new Error('lost')));
        return { unsubscribe: () => (subscribers -= 1) };
      },
    });
    const read = async (values: AsyncIterable<unknown>): Promise<unknown[]> => {
      const all: unknown[] = [];
      for await (const value of values) all.push(value);
      return all;
    };

    expect(await read(valuesOf(observableOf('complete')) as AsyncIterable<unknown>)).toEqual([{ id: 1 }, { id: 2 }]);
    await expect(read(valuesOf(observableOf('error')) as AsyncIterable<unknown>)).rejects.toThrow('lost');
    subscribers = 0;
    await (valuesOf({ subscribe: () => ({ unsubscribe: () => (subscribers -= 1) }) }) as ReadableStream).cancel();
    expect(subscribers).toBe(-1);
  });

  it('answer a wrong body as the README shows', async () => {
    const { NewOrder } = classesOf('class NewOrder');
    const sent = { customer: { name: 5 }, lines: [{ product_id: 'a' }] };

    // The text above the answer holds the body.
    expect(DOCUMENTS).toContain('`{ "customer": { "name": 5 }, "lines": [{ "product_id": "a" }] }`');
    expect(await answerOf(bodyController(NewOrder!), '/examples', jsonRequest(sent))).toEqual({
      status: 400,
      body: JSON.parse(blockOf('json', 'customer.name must be a string')),
    });
  });

  it('give the errors that the migration guide shows', async () => {
    const { SignUp } = classesOf('class SignUp');
    const { status, body } = await answerOf(
      bodyController(SignUp!),
      '/examples',
      jsonRequest({ first_name: 1, tags: ['a', 5] }),
    );

    // The text above the class holds the body, and that above the errors their detail.
    expect(DOCUMENTS).toContain('`{ "first_name": 1, "tags": ["a", 5] }`');
    expect(DOCUMENTS).toContain(`Now the \`detail\` is \`${String(body.detail)}\``);
    expect(status).toBe(400);
    expect(body.errors).toEqual(JSON.parse(blockOf('json', 'tags[1] must be a string')));
  });

  it('use one class for a request and its response', async () => {
    const { Article } = classesOf('class Article ');
    @JsonController('/examples')
    class ArticleController {
      @Post('/')
      @ResponseSchema(Article!)
      post(@Body({ type: Article! }) article: { title: string }): unknown {
        return article.title === 'stored' ? { id: 1, title: article.title } : { title: article.title };
      }
    }

    expect(await answerOf(ArticleController, '/examples', jsonRequest({ title: 'stored' }))).toEqual({
      status: 200,
      body: { id: 1, title: 'stored' },
    });
    expect(await answerOf(ArticleController, '/examples', jsonRequest({ title: 'lost' }))).toEqual({
      status: 500,
      body: SERVER_ERROR,
    });
  });

  it('read the request in a rule and in a transform', async () => {
    const { Product } = classesOf('class IsOwnTenant');
    @JsonController('/examples')
    class ProductController {
      @Post('/')
      post(@Body({ type: Product! }) product: object): unknown {
        return product;
      }
    }
    const body = { id: 1, tenant: 'acme', name: { en: 'Desk', it: 'Scrivania' } };
    const post = (headers: Record<string, string>): Promise<{ status: number; body: any }> => {
      const request = jsonRequest(body);
      return answerOf(ProductController, '/examples', { ...request, headers: { ...request.headers, ...headers } });
    };

    expect(await post({ 'x-tenant': 'acme', 'accept-language': 'it' })).toEqual({
      status: 200,
      body: { id: 1, tenant: 'acme', name: 'Scrivania' },
    });
    expect((await post({ 'x-tenant': 'acme', 'accept-language': 'fr' })).body.name).toBe('Desk');
    expect((await post({ 'x-tenant': 'other' })).body.detail).toBe('Request body is invalid: tenant (isOwnTenant)');
  });

  it('read and send a bigint as the text of its digits', async () => {
    const { InvoiceController } = classesOf('class Invoice {');
    const id = '9007199254740993123';
    expect(await answerOf(InvoiceController!, `/invoices/${id}`)).toEqual({ status: 200, body: { id } });
    const created = await answerOf(InvoiceController!, '/invoices', jsonRequest({ customerId: id }));
    expect(created).toEqual({ status: 200, body: { customerId: id } });
  });

  it('make a value of another library only of the right text', async () => {
    const { PostUpdate } = classesOf('class PostUpdate');
    const post = (author: unknown): Promise<{ status: number; body: any }> =>
      answerOf(bodyController(PostUpdate!), '/examples', jsonRequest({ author }));
    const id = '65f0c0c0c0c0c0c0c0c0c0c0';

    expect(await post(id)).toEqual({ status: 200, body: { author: id } });
    for (const wrong of ['65f0', 5, {}]) {
      expect(await post(wrong)).toEqual({
        status: 400,
        body: problem(400, 'ParamValidationError', 'Request body is invalid: author (isInstance)', {
          errors: [
            {
              property: 'author',
              value: wrong,
              children: [],
              constraints: { isInstance: 'author must be an instance of ObjectId' },
            },
          ],
        }),
      });
    }
  });
});
