import { IsInt } from '@kken94/class-validator';
import { Body } from '../../src/decorators/body.decorator';
import { BodyParam } from '../../src/decorators/body-param.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { createParamDecorator } from '../../src/decorators/create-param-decorator.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import type * as api from '../../src/index';
import type { Action, AnyClass } from '../../src/index';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { problem } from '../utilities/problems';
import { jsonRequest, later } from '../utilities/requests';

// A decorator made by createParamDecorator() with `body: true` receives the parsed body as the second argument of its
// function, also on an action that reads the body in no other way (#133). Without the option it receives none, and the
// action parses none.

/** Gives the body as the decorator receives it. */
const Received = createParamDecorator({ body: true, value: (_action, body) => body });

/** Gives one value of the body, later, as a decorator that asks a database does. */
const Tenant = createParamDecorator({
  body: true,
  required: true,
  value: (_action, body) => later((body as { tenant?: unknown }).tenant),
});

/** Gives what a decorator without the option finds: its second argument, and the body on the request. */
const Found = createParamDecorator({
  value: (action: Action, body) => ({ argument: body, parsed: (action.request as { body?: unknown }).body }),
});

class Order {
  @IsInt()
  count: number;
}

const Count = createParamDecorator({ body: true, value: (_action, body) => (body as { count?: unknown }).count });

@JsonController('/json')
class JsonBodyController {
  @Post('/decorator')
  decorator(@Received body: unknown): unknown {
    return { body };
  }

  @Post('/body')
  body(@Body() body: unknown): unknown {
    return { body };
  }

  @Post('/together')
  together(
    @Received first: { user: object },
    @Body() body: unknown,
    @BodyParam('user', { type: Object }) user: object,
    @Received second: unknown,
  ): unknown {
    return { same: [body === first, second === first, user === first.user], body };
  }

  @Post('/tenant')
  tenant(@Tenant tenant: string): unknown {
    return { tenant };
  }

  @Post('/typed')
  typed(@Received order: Order, @Count count: number): unknown {
    return { isOrder: order instanceof Order, order, count };
  }

  @Post('/without')
  without(@Found found: unknown): unknown {
    return found;
  }

  @Post('/without-next-to-body')
  withoutNextToBody(@Found found: unknown, @Body() body: unknown): unknown {
    return { found, body };
  }
}

@Controller('/text')
class TextBodyController {
  @Post('/decorator')
  decorator(@Received body: unknown): string {
    return JSON.stringify({ body });
  }

  // The type keeps a text, which Object would parse as JSON.
  @Post('/body')
  body(@Body({ type: String }) body: unknown): string {
    return JSON.stringify({ body });
  }
}

abstract class InheritedTenantController {
  @Post('/tenant')
  tenant(@Tenant tenant: string): unknown {
    return { tenant };
  }
}

@JsonController('/inherited')
class InheritingController extends InheritedTenantController {}

describe.each(drivers)('a custom decorator that reads the body on %s', (driver, create) => {
  const server = serve(() =>
    create({
      controllers: [JsonBodyController, TextBodyController, InheritingController],
      development: false,
    }),
  );

  async function answer(path: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
    const response = await fetch(`${server.url}${path}`, { method: 'POST', ...init });
    return { status: response.status, body: await response.json() };
  }

  it.each<[string, RequestInit, { status: number; body: unknown }]>([
    ['the parsed value of a body', jsonRequest({ a: [1] }), { status: 200, body: { body: { a: [1] } } }],
    ['{} for a request without a body', {}, { status: 200, body: { body: {} } }],
    [
      'the 400 of a malformed body',
      { ...jsonRequest({}), body: '{"a":' },
      { status: 400, body: problem(400, 'BadRequestError', 'The request body cannot be parsed.') },
    ],
    [
      'the 413 of a body over the limit',
      jsonRequest({ a: 'x'.repeat(1024 * 1024) }),
      { status: 413, body: problem(413, 'PayloadTooLargeError', 'The request body is too large.') },
    ],
    [
      'the 415 of a body that is not JSON',
      { headers: { 'content-type': 'text/csv' }, body: 'a' },
      {
        status: 415,
        body: problem(415, 'UnsupportedMediaTypeError', 'The media type of the request body is not supported.'),
      },
    ],
  ])('gets %s, as @Body() does', async (_label, init, expected) => {
    expect(await answer('/json/body', init)).toEqual(expected);
    expect(await answer('/json/decorator', init)).toEqual(expected);
  });

  it('gets the body of an action that is not JSON, as @Body() does', async () => {
    // Express parses text there, and Koa forms.
    const [init, body]: [RequestInit, unknown] =
      driver === 'express'
        ? [{ headers: { 'content-type': 'text/plain' }, body: 'Ada' }, 'Ada']
        : [{ body: new URLSearchParams({ name: 'Ada' }) }, { name: 'Ada' }];
    expect(await answer('/text/body', init)).toEqual({ status: 200, body: { body } });
    expect(await answer('/text/decorator', init)).toEqual({ status: 200, body: { body } });
  });

  it('sees the same value as the other decorators that read the body', async () => {
    const body = { user: { name: 'Ada' } };
    expect(await answer('/json/together', jsonRequest(body))).toEqual({
      status: 200,
      body: { same: [true, true, true], body },
    });
  });

  it('is required for the value that it gives, not for the body', async () => {
    const missing = { status: 400, body: problem(400, 'ParamRequiredError', 'Parameter 0 is required.') };
    expect(await answer('/json/tenant', jsonRequest({ tenant: 'acme' }))).toEqual({
      status: 200,
      body: { tenant: 'acme' },
    });
    expect(await answer('/json/tenant', jsonRequest({ user: 'Ada' }))).toEqual(missing);
    expect(await answer('/json/tenant', {})).toEqual(missing);
  });

  it('gives its value without conversion or validation, whatever the type of the parameter', async () => {
    const order = { count: 'three', other: true };
    expect(await answer('/json/typed', jsonRequest(order))).toEqual({
      status: 200,
      body: { isOrder: false, order, count: 'three' },
    });
  });

  it('gets no body without the option, and the action takes one of any media type unread', async () => {
    for (const init of [jsonRequest({ a: 1 }), { headers: { 'content-type': 'text/csv' }, body: 'a' }]) {
      expect(await answer('/json/without', init)).toEqual({ status: 200, body: {} });
    }
    // Next to a decorator that reads the body, it finds the body on the request only.
    expect(await answer('/json/without-next-to-body', jsonRequest({ a: 1 }))).toEqual({
      status: 200,
      body: { found: { parsed: { a: 1 } }, body: { a: 1 } },
    });
  });

  it('works on an action that a controller inherits', async () => {
    expect(await answer('/inherited/tenant', jsonRequest({ tenant: 'acme' }))).toEqual({
      status: 200,
      body: { tenant: 'acme' },
    });
  });
});

describe.each(drivers)('a custom decorator of another copy of the library on %s', (_driver, create) => {
  /** Loads another copy of the library, with modules of its own, as the other build is. */
  async function loadCopy(): Promise<typeof api> {
    let copy: typeof api | undefined;
    await jest.isolateModulesAsync(async () => {
      copy = await import('../../src/index');
    });
    if (copy === undefined) throw new Error('The copy did not load.');
    expect(copy.createParamDecorator).not.toBe(createParamDecorator);
    return copy;
  }

  /** A controller declared with the decorators of the copy. */
  async function copiedController(): Promise<AnyClass> {
    const copy = await loadCopy();
    const CopiedName = copy.createParamDecorator({
      body: true,
      value: (_action, body) => (body as { name?: unknown }).name,
    });

    @copy.JsonController('/copied')
    class CopiedController {
      @copy.Post('/')
      name(@CopiedName name: unknown): unknown {
        return { name };
      }
    }
    return CopiedController;
  }

  const server = serve(async () => create({ controllers: [await copiedController()] }));

  it('receives the body too', async () => {
    const response = await fetch(`${server.url}/copied`, jsonRequest({ name: 'Ada' }));
    expect(await response.json()).toEqual({ name: 'Ada' });
  });
});
