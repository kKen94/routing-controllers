import { instanceToPlain, plainToInstance, Transform, type ClassTransformOptions } from '@kken94/class-transformer';
import {
  IsString,
  Validate,
  ValidateBy,
  ValidatorConstraint,
  type ValidationArguments,
  toStandardSchema,
  type ValidatorConstraintInterface,
  type ValidatorOptions,
} from '@kken94/class-validator';
import {
  Body,
  BodyParam,
  ContentType,
  CookieParams,
  createParamDecorator,
  CurrentUser,
  Get,
  HeaderParams,
  Interceptor,
  JsonController,
  Params,
  Post,
  QueryParam,
  QueryParams,
  ResponseClassTransformOptions,
  Session,
  UseBefore,
  type Action,
  type AnyClass,
  type InterceptorInterface,
  type RoutingControllersOptions,
} from '../../src';
import { ResponseSchema } from '../../src/openapi';
import { drivers } from '../utilities/drivers';
import type { ServerFactory } from '../utilities/drivers';
import { listen, serve } from '../utilities/listen';
import { problem } from '../utilities/problems';
import { jsonRequest, later } from '../utilities/requests';

// The functions of the decorators of class-transformer and of class-validator receive the action of the request as
// their context.

/** The action, as a class that serves both frameworks types it: their requests both have get(). */
type RequestContext = Action<{ get(header: string): string | undefined }> | undefined;

/** What the functions of the classes received as their context, in the order of their calls. */
const seen: unknown[] = [];

/** The action of the last request, as its interceptor received it. */
let intercepted: Action | undefined;

@Interceptor()
class ActionInterceptor implements InterceptorInterface {
  intercept(action: Action, content: unknown): unknown {
    intercepted = action;
    return content;
  }
}

class Note {
  @Transform(({ value, context }: { value: unknown; context: unknown }) => {
    seen.push(context);
    return value;
  })
  @ValidateBy({
    name: 'isSeen',
    validator: {
      validate: (_value, args) => {
        seen.push(args?.context);
        return true;
      },
    },
  })
  text!: string;
}

/**
 * Gives the request a session that is an instance of its class, as a store in memory does.
 */
class NoteSession {
  use(requestOrContext: { session?: unknown }, responseOrNext: unknown, next?: () => unknown): unknown {
    requestOrContext.session = Object.assign(new Note(), { text: 'a' });
    return (next ?? (responseOrNext as () => unknown))();
  }
}

/**
 * Sends a request to an application of its own and gives the contexts that its classes received.
 */
async function contextsOf(
  create: ServerFactory,
  options: RoutingControllersOptions,
  path: string,
  request?: RequestInit,
): Promise<unknown[]> {
  const server = await listen(create({ interceptors: [ActionInterceptor], ...options }));
  seen.length = 0;
  try {
    const response = await fetch(`${server.url}${path}`, request);
    // The whole answer, so that a stream has sent all its values.
    const text = await response.text();
    if (response.status !== 200) throw new Error(`${String(response.status)} ${text}`);
    return [...seen];
  } finally {
    await server.close();
  }
}

/**
 * A controller whose action receives a note and sends it back, with the options of its parameter and a decorator.
 */
function noteController(
  body: { transform?: ClassTransformOptions; validate?: ValidatorOptions } = {},
  decorate: MethodDecorator = () => undefined,
): AnyClass {
  @JsonController('/notes')
  class NoteController {
    @Post('/')
    @ResponseSchema(Note)
    @decorate
    add(@Body(body) note: Note): Note {
      return note;
    }
  }
  return NoteController;
}

describe.each(drivers)('the context of a request on %s', (_driver, create) => {
  it('is the object that the interceptors, the checkers and the custom decorators receive', async () => {
    const received: Action[] = [];
    const Received = createParamDecorator({ value: action => received.push(action) });

    @JsonController('/notes')
    class NoteController {
      @Post('/')
      add(@Body() note: Note, @CurrentUser() user: unknown, @Received custom: unknown): unknown[] {
        return [note, user, custom];
      }
    }

    const contexts = await contextsOf(
      create,
      {
        controllers: [NoteController],
        currentUserChecker: action => received.push(action),
      },
      '/notes',
      jsonRequest({ text: 'a' }),
    );

    // The transform and the rule of the body, then the transform of the result.
    expect(contexts).toHaveLength(3);
    expect(received).toHaveLength(2);
    for (const context of [...contexts, ...received]) expect(context).toBe(intercepted);
    expect(Object.keys(intercepted ?? {})).toContain('request');
  });

  it('reaches every parameter with a class', async () => {
    @JsonController('/notes')
    class NoteController {
      @Post('/:text')
      all(
        @Params() params: Note,
        @QueryParams() query: Note,
        @HeaderParams() headers: Note,
        @CookieParams() cookies: Note,
        @QueryParam('one') one: Note,
        @BodyParam('note') note: Note,
        @BodyParam('notes', { type: Note }) notes: Note[],
      ): string {
        return [params, query, headers, cookies, one, note, ...notes].map(({ text }) => text).join('');
      }
    }
    const request = jsonRequest({ note: { text: 'd' }, notes: [{ text: 'e' }, { text: 'f' }] });

    const contexts = await contextsOf(create, { controllers: [NoteController] }, '/notes/a?text=b&one={"text":"c"}', {
      ...request,
      headers: { ...request.headers, text: 'g', cookie: 'text=h' },
    });

    // The transform and the rule of each of the seven notes, and of the second item of the list.
    expect(contexts).toHaveLength(16);
    for (const context of contexts) expect(context).toBe(intercepted);
  });

  it('reaches the rules of an instance that the application keeps, such as the one of a session', async () => {
    @JsonController('/notes')
    class NoteController {
      @Get('/')
      @UseBefore(NoteSession)
      get(@Session({ validate: true }) note: Note): string {
        return note.text;
      }
    }

    // class-transformer has nothing to build: only the rule runs.
    const contexts = await contextsOf(create, { controllers: [NoteController] }, '/notes');
    expect(contexts).toHaveLength(1);
    expect(contexts[0]).toBe(intercepted);
  });

  it('reaches the result, its validation, and each value of a stream', async () => {
    @JsonController('/notes')
    class NoteController {
      @Get('/one')
      @ResponseSchema(Note)
      one(): Note {
        return Object.assign(new Note(), { text: 'a' });
      }

      @Get('/values')
      @ResponseSchema(Note, { isArray: true })
      async *values(): AsyncGenerator<Note> {
        yield this.one();
        yield await later(this.one());
      }

      @Get('/lines')
      @ContentType('application/x-ndjson')
      lines(): AsyncIterable<Note> {
        return this.values();
      }

      @Get('/events')
      @ContentType('text/event-stream')
      async *events(): AsyncGenerator<unknown> {
        for await (const data of this.values()) yield { data };
      }
    }
    const options = { controllers: [NoteController], responseValidation: true };

    // For each note: the transform of what goes out, and with a schema the transform and the rule of what went out.
    const calls: [path: string, count: number][] = [
      ['one', 3],
      ['values', 6],
      ['lines', 2],
      ['events', 2],
    ];
    for (const [path, count] of calls) {
      const contexts = await contextsOf(create, options, `/notes/${path}`);
      expect([path, contexts.length]).toEqual([path, count]);
      for (const context of contexts) expect(context).toBe(intercepted);
    }
  });

  describe.each<[name: string, context: unknown]>([
    ['a context of the application', { from: 'the application' }],
    ['context: undefined', undefined],
  ])('gives way to %s', (_name, context) => {
    const own = { context };
    // The calls for a note: the transform and the rule of the request, the transform of the result, then the transform
    // and the rule of its validation.
    const none = [false, false, false, false, false];
    const cases: [place: string, options: RoutingControllersOptions, controller: AnyClass, own: boolean[]][] = [
      ['no option', {}, noteController(), none],
      ['plainToInstanceOptions', { plainToInstanceOptions: own }, noteController(), [true, ...none.slice(1)]],
      ['validation', { validation: own }, noteController(), [false, true, false, false, false]],
      ['instanceToPlainOptions', { instanceToPlainOptions: own }, noteController(), [false, false, true, true, false]],
      ['responseValidation', { responseValidation: own }, noteController(), [false, false, false, false, true]],
      ['transform', {}, noteController({ transform: own }), [true, ...none.slice(1)]],
      ['validate', {}, noteController({ validate: own }), [false, true, false, false, false]],
      [
        '@ResponseClassTransformOptions()',
        {},
        noteController({}, ResponseClassTransformOptions(own)),
        [false, false, true, true, false],
      ],
    ];

    it.each(cases)('in %s', async (_place, options, controller, expected) => {
      const contexts = await contextsOf(
        create,
        { responseValidation: true, ...options, controllers: [controller] },
        '/notes',
        jsonRequest({ text: 'a' }),
      );

      expect(contexts).toHaveLength(expected.length);
      for (const [index, isOwn] of expected.entries()) expect(contexts[index]).toBe(isOwn ? context : intercepted);
    });
  });

  it('does not reach a Standard Schema, whose interface has no place for it', async () => {
    const schema = toStandardSchema(Note, { transform: plain => plainToInstance(Note, plain) });

    @JsonController('/notes')
    class NoteController {
      @Post('/')
      add(@Body({ schema }) note: Note): string {
        return note.text;
      }
    }

    expect(await contextsOf(create, { controllers: [NoteController] }, '/notes', jsonRequest({ text: 'a' }))).toEqual([
      undefined,
      undefined,
    ]);
  });

  it('is in no error and in no response', async () => {
    const errors: unknown[] = [];

    @JsonController('/notes')
    class NoteController {
      @Post('/')
      add(@Body() note: Refused): Refused {
        return note;
      }

      @Get('/')
      @ResponseSchema(Refused)
      get(): Refused {
        return Object.assign(new Refused(), { text: 5 });
      }
    }
    const validationError = { target: true, value: true };
    const server = await listen(
      create({
        controllers: [NoteController],
        interceptors: [ActionInterceptor],
        development: true,
        validation: { validationError },
        responseValidation: { validationError },
        errorFormatter: (error, _action, response) => {
          errors.push(error);
          return response;
        },
      }),
    );
    try {
      const headers = { 'x-marker': 'marked' };
      const refused = await fetch(`${server.url}/notes`, {
        ...jsonRequest({ text: 5 }),
        headers: { 'content-type': 'application/json', ...headers },
      });
      const wrong = await fetch(`${server.url}/notes`, { headers });

      expect([refused.status, wrong.status]).toEqual([400, 500]);
      expect(await refused.text()).not.toContain('marked');
      expect(await wrong.text()).not.toContain('marked');
      expect(errors).toHaveLength(2);
      for (const error of errors) expect(holdsText(error, 'marked')).toBe(false);
      // The search finds it where it is.
      expect(holdsText({ error: [intercepted] }, 'marked')).toBe(true);
    } finally {
      await server.close();
    }
  });

  describe('of requests at the same time', () => {
    @ValidatorConstraint({ name: 'isOwnTenant' })
    class IsOwnTenant implements ValidatorConstraintInterface {
      validate(tenant: unknown, { context }: ValidationArguments<object, RequestContext>): boolean {
        return tenant === context?.request.get('x-tenant');
      }
    }

    @ValidatorConstraint({ name: 'isOwnTenantLater', async: true })
    class IsOwnTenantLater implements ValidatorConstraintInterface {
      async validate(tenant: unknown, { context }: ValidationArguments<object, RequestContext>): Promise<boolean> {
        await later(undefined);
        return tenant === context?.request.get('x-tenant');
      }
    }

    class Order {
      @Validate(IsOwnTenant)
      @Validate(IsOwnTenantLater)
      tenant!: string;

      @Transform<string, Order, RequestContext>(
        ({ value, context }) => `${value} for ${String(context?.request.get('x-tenant'))}`,
        { toPlainOnly: true },
      )
      title!: string;
    }

    @JsonController('/orders')
    class OrderController {
      @Post('/')
      async add(@Body() order: Order): Promise<Order> {
        return later(order);
      }
    }

    const server = serve(() => create({ controllers: [OrderController] }));

    async function order(tenant: string, header = tenant): Promise<{ status: number; body: unknown }> {
      const response = await fetch(`${server.url}/orders`, {
        ...jsonRequest({ tenant, title: 'Order' }),
        headers: { 'content-type': 'application/json', 'x-tenant': header },
      });
      return { status: response.status, body: await response.json() };
    }

    it('is that of each, for synchronous and asynchronous rules alike', async () => {
      const tenants = Array.from({ length: 20 }, (_item, index) => `tenant-${String(index)}`);

      expect(await Promise.all(tenants.map(tenant => order(tenant)))).toEqual(
        tenants.map(tenant => ({ status: 200, body: { tenant, title: `Order for ${tenant}` } })),
      );
      expect(await order('tenant-1', 'tenant-2')).toMatchObject({
        status: 400,
        body: problem(400, 'ParamValidationError', 'Request body is invalid: tenant (isOwnTenant, isOwnTenantLater)'),
      });
    });

    it('is undefined outside a request', () => {
      expect(instanceToPlain(Object.assign(new Order(), { tenant: 'a', title: 'Order' }))).toEqual({
        tenant: 'a',
        title: 'Order for undefined',
      });
    });
  });
});

class Refused {
  @IsString()
  text!: string;
}

/**
 * Whether a text is anywhere in a value: in its own properties, hidden ones included, and in those of what they hold.
 */
function holdsText(value: unknown, text: string, visited = new Set<unknown>()): boolean {
  if (typeof value === 'string') return value.includes(text);
  if (typeof value !== 'object' || value === null || visited.has(value)) return false;
  visited.add(value);
  return Reflect.ownKeys(value).some(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return holdsText(descriptor?.value, text, visited);
  });
}
