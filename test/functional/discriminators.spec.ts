import { Discriminator, Expose, plainToInstance, Type } from '@kken94/class-transformer';
import { IsBoolean, IsInt, IsString, toStandardSchema, ValidateNested } from '@kken94/class-validator';
import {
  Body,
  CookieParams,
  Get,
  HeaderParams,
  JsonController,
  Post,
  QueryParam,
  QueryParams,
  Req,
  type ErrorFormatter,
} from '../../src';
import { ResponseSchema } from '../../src/openapi';
import { drivers } from '../utilities/drivers';
import { listen, serve } from '../utilities/listen';
import { problem, SERVER_ERROR } from '../utilities/problems';
import { jsonRequest } from '../utilities/requests';

// A property whose class a discriminator chooses, such as `__type`, is read from the plain value, never deleted from
// it: the server builds instances from the bodies of requests and from the plain results that it validates, and
// these objects are the request's, or the application's, which keep the discriminator for every later reader
// (typestack/class-transformer#239).

abstract class Animal {
  @IsString()
  name!: string;
}

class Cat extends Animal {
  @IsBoolean()
  indoor!: boolean;
}

class Dog extends Animal {
  @IsInt()
  goodness!: number;
}

class Owner {
  @IsString()
  owner!: string;

  @ValidateNested()
  @Type(() => Animal, {
    discriminator: {
      property: '__type',
      subTypes: [
        { value: Cat, name: 'cat' },
        { value: Dog, name: 'dog' },
      ],
    },
  })
  pet!: Cat | Dog;
}

/**
 * A result that the application keeps, as a cache would: every response sends the same object.
 */
const cached = { owner: 'Ann', pet: { __type: 'dog', name: 'Rex', goodness: 10 } };

@JsonController('/pets')
class PetController {
  @Get('/instance')
  @ResponseSchema(Owner)
  instance(): Owner {
    return Object.assign(new Owner(), { owner: 'Ann', pet: Object.assign(new Cat(), { name: 'Tom', indoor: true }) });
  }

  @Get('/cached', { transformResponse: false })
  @ResponseSchema(Owner)
  cached(): unknown {
    return cached;
  }

  @Post('/plain', { transformRequest: false })
  plain(@Body() owner: Owner, @Req() request: { body: unknown }): unknown {
    return { owner, isRequestBody: owner === request.body, isInstance: owner instanceof Owner };
  }

  @Post('/instance')
  built(@Body() owner: Owner): unknown {
    return { isCat: owner.pet instanceof Cat, isDog: owner.pet instanceof Dog };
  }
}

describe.each(drivers)('discriminators on %s', (_driver, create) => {
  const server = serve(() => create({ controllers: [PetController], responseValidation: true }));

  async function json(response: Promise<Response>): Promise<{ status: number; body: unknown }> {
    const received = await response;
    return { status: received.status, body: await received.json() };
  }

  it('sends the discriminator of a result whose plain value is validated', async () => {
    const expected = { status: 200, body: { owner: 'Ann', pet: { name: 'Tom', indoor: true, __type: 'cat' } } };

    expect(await json(fetch(`${server.url}/pets/instance`))).toEqual(expected);
    expect(await json(fetch(`${server.url}/pets/instance`))).toEqual(expected);
  });

  it('keeps the discriminator of a result that the application sends as it is, for every later response', async () => {
    const expected = { status: 200, body: { owner: 'Ann', pet: { __type: 'dog', name: 'Rex', goodness: 10 } } };

    expect(await json(fetch(`${server.url}/pets/cached`))).toEqual(expected);
    expect(await json(fetch(`${server.url}/pets/cached`))).toEqual(expected);
    expect(cached.pet.__type).toBe('dog');
  });

  it('keeps the discriminator of a body that the action receives as it is', async () => {
    const body = { owner: 'Ann', pet: { __type: 'cat', name: 'Tom', indoor: true } };

    expect(await json(fetch(`${server.url}/pets/plain`, jsonRequest(body)))).toEqual({
      status: 200,
      body: { owner: body, isRequestBody: true, isInstance: false },
    });
  });

  it('builds the class that the discriminator names, request after request', async () => {
    const body = { owner: 'Ann', pet: { __type: 'dog', name: 'Rex', goodness: 10 } };

    for (let request = 0; request < 2; request++) {
      expect(await json(fetch(`${server.url}/pets/instance`, jsonRequest(body)))).toEqual({
        status: 200,
        body: { isCat: false, isDog: true },
      });
    }
  });
});

// A class with a discriminator of its own stands for its subclasses, wherever a value has it: in a parameter, in a list
// and in a property. A name that is none of theirs is refused as any other wrong value, and no instance is built.

@Discriminator({
  property: 'kind',
  subTypes: () => [
    { name: 'circle', value: Circle },
    { name: 'square', value: Square },
  ],
})
abstract class Shape {}

class Circle extends Shape {
  @IsInt()
  radius!: number;
}

class Square extends Shape {
  @IsInt()
  @Expose({ name: 'side_cm' })
  side!: number;
}

class Drawing {
  @IsString()
  title!: string;

  @ValidateNested({ each: true })
  @Type(() => Shape)
  @Expose({ path: ['canvas', 'shapes'] })
  shapes!: Shape[];
}

@Discriminator({ property: 'kind', subTypes: () => [{ name: 'todo', value: Todo }], fallback: () => OtherNote })
abstract class Note {
  @IsString()
  text!: string;
}

class Todo extends Note {
  @IsBoolean()
  done!: boolean;
}

class OtherNote extends Note {}

function className(value: object): string {
  return value.constructor.name;
}

@JsonController('/shapes')
class ShapeController {
  @Post('/')
  add(@Body() shape: Shape): unknown {
    return { ...shape, class: className(shape) };
  }

  @Post('/list')
  list(@Body({ type: Shape }) shapes: Shape[]): unknown {
    return shapes.map(className);
  }

  @Post('/drawing')
  draw(@Body() drawing: Drawing): unknown {
    return drawing.shapes.map(className);
  }

  @Post('/unvalidated')
  unvalidated(@Body({ validate: false }) shape: Shape): unknown {
    return className(shape);
  }

  @Post('/plain', { transformRequest: false })
  plain(@Body() shape: Shape): unknown {
    return shape;
  }

  @Post('/circle')
  circle(@Body() circle: Circle): unknown {
    return className(circle);
  }

  @Post('/note')
  note(@Body() note: Note): unknown {
    return className(note);
  }

  @Post('/hidden')
  hidden(@Body({ validate: { validationError: { value: false } } }) shape: Shape): unknown {
    return className(shape);
  }

  @Post('/schema')
  schema(
    @Body({ schema: toStandardSchema(Drawing, { transform: plain => plainToInstance(Drawing, plain) }) })
    drawing: Drawing,
  ): unknown {
    return drawing.shapes.map(className);
  }

  @Get('/query')
  query(@QueryParams() shape: Shape): unknown {
    return { ...shape, class: className(shape) };
  }

  @Get('/one')
  one(@QueryParam('shape') shape: Shape): unknown {
    return className(shape);
  }

  @Get('/headers')
  headers(@HeaderParams() shape: Shape): unknown {
    return className(shape);
  }

  @Get('/cookies')
  cookies(@CookieParams() shape: Shape): unknown {
    return className(shape);
  }

  @Get('/sent')
  @ResponseSchema(Shape, { isArray: true })
  sent(): unknown {
    return [Object.assign(new Circle(), { radius: 1 }), Object.assign(new Square(), { side: 2 })];
  }

  @Get('/sent/unknown')
  @ResponseSchema(Shape, { isArray: true })
  sentUnknown(): unknown {
    return [Object.assign(new Circle(), { radius: 1 }), { kind: 'blob' }];
  }
}

describe.each(drivers)('a class with a discriminator of its own on %s', (_driver, create) => {
  const errors: unknown[] = [];
  const errorFormatter: ErrorFormatter = (error, _action, response) => {
    errors.push(error);
    return response;
  };
  const server = serve(() => create({ controllers: [ShapeController], responseValidation: true, errorFormatter }));

  async function send(path: string, request?: RequestInit): Promise<{ status: number; body: any }> {
    const response = await fetch(`${server.url}/shapes${path}`, request);
    return { status: response.status, body: await response.json() };
  }

  /** The error of a name that is none of the shapes. */
  const wrongKind = (value?: unknown): object => ({
    property: 'kind',
    ...(value !== undefined && { value }),
    children: [],
    constraints: { isIn: 'kind must be one of the following values: circle, square' },
  });

  it('gives an instance of the subclass that the value names, with the rules of the subclass', async () => {
    expect(await send('/', jsonRequest({ kind: 'circle', radius: 5 }))).toEqual({
      status: 200,
      body: { radius: 5, class: 'Circle' },
    });
    expect((await send('/', jsonRequest({ kind: 'square', radius: 5 }))).body.detail).toBe(
      'Request body is invalid: side_cm (isInt)',
    );
    expect((await send('/list', jsonRequest([{ kind: 'square', side_cm: 1 }, { kind: 'circle' }]))).body.detail).toBe(
      'Request body is invalid: [1].radius (isInt)',
    );
    expect((await send('/list', jsonRequest([{ kind: 'square', side_cm: 1 }]))).body).toEqual(['Square']);
  });

  it('takes the subclasses in the other parameters, and converts their strings by the class that they name', async () => {
    expect((await send('/query?kind=circle&radius=5')).body).toEqual({ radius: 5, class: 'Circle' });
    expect((await send('/query?kind=square&side_cm=6')).body).toEqual({ side: 6, class: 'Square' });
    expect((await send('/query?kind=square&side_cm=a')).body.detail).toBe(
      'Given parameter side_cm is invalid: its value cannot be parsed into number.',
    );
    expect((await send('/one?shape={"kind":"circle","radius":1}')).body).toBe('Circle');
    expect((await send('/headers', { headers: { kind: 'circle', radius: '1' } })).body).toBe('Circle');
    expect((await send('/cookies', { headers: { cookie: 'kind=square; side_cm=1' } })).body).toBe('Square');
  });

  it.each<[name: string, sent: Record<string, unknown>]>([
    ['unknown', { kind: 'blob' }],
    ['missing', {}],
    ['null', { kind: null }],
    ['of another type', { kind: { name: 'circle' } }],
  ])('refuses a name that is %s, as @IsIn() does', async (_name, sent) => {
    expect(await send('/', jsonRequest({ ...sent, radius: 'not looked at' }))).toEqual({
      status: 400,
      body: problem(400, 'ParamValidationError', 'Request body is invalid: kind (isIn)', {
        errors: [wrongKind(sent.kind)],
      }),
    });
  });

  it('names the place of the client, and gives the value that stopped the instance no other error', async () => {
    const drawing = { title: 5, canvas: { shapes: [{ kind: 'circle' }, { kind: 'blob' }, { kind: 'drop' }] } };

    expect((await send('/drawing', jsonRequest(drawing))).body).toEqual(
      problem(400, 'ParamValidationError', 'Request body is invalid: canvas.shapes[1].kind (isIn)', {
        errors: [
          {
            property: 'canvas',
            children: [{ property: 'shapes', children: [{ property: '1', children: [wrongKind('blob')] }] }],
          },
        ],
      }),
    );
  });

  it('reports the other items of a list, each a value of its own', async () => {
    const { status, body } = await send(
      '/list',
      jsonRequest([{ kind: 'blob' }, { kind: 'circle' }, { kind: 'circle', radius: 1 }, {}]),
    );

    expect(status).toBe(400);
    expect(body.detail).toBe('Request body is invalid: [0].kind (isIn), [1].radius (isInt), [3].kind (isIn)');
    expect(body.errors[0]).toEqual({ property: '0', value: { kind: 'blob' }, children: [wrongKind('blob')] });
    expect(body.errors[2]).toEqual({ property: '3', value: {}, children: [wrongKind()] });
  });

  it('leaves the value out where the parameter hides its values', async () => {
    expect((await send('/headers', { headers: { kind: 'blob' } })).body.errors).toEqual([wrongKind()]);
    expect((await send('/hidden', jsonRequest({ kind: 'blob' }))).body.errors).toEqual([wrongKind()]);
  });

  it('refuses it with validate: false and with transformRequest: false too, which cannot do without its class', async () => {
    const detail = 'Request body is invalid: kind (isIn)';

    expect((await send('/unvalidated', jsonRequest({ kind: 'blob' }))).body.detail).toBe(detail);
    expect((await send('/unvalidated', jsonRequest({ kind: 'circle' }))).body).toBe('Circle');
    expect((await send('/plain', jsonRequest({ kind: 'blob' }))).body.detail).toBe(detail);
    expect((await send('/plain', jsonRequest({ kind: 'circle', radius: 1 }))).body).toEqual({
      kind: 'circle',
      radius: 1,
    });
  });

  it('lets a missing name through for a subclass, and refuses the name of another', async () => {
    expect((await send('/circle', jsonRequest({ radius: 1 }))).body).toBe('Circle');
    expect((await send('/circle', jsonRequest({ kind: 'square', radius: 1 }))).body.errors).toEqual([
      {
        property: 'kind',
        value: 'square',
        children: [],
        constraints: { isIn: 'kind must be one of the following values: circle' },
      },
    ]);
  });

  it('gives the fallback class the values with another name, and those without one', async () => {
    expect((await send('/note', jsonRequest({ kind: 'todo', text: 'a', done: true }))).body).toBe('Todo');
    expect((await send('/note', jsonRequest({ kind: 'letter', text: 'a' }))).body).toBe('OtherNote');
    expect((await send('/note', jsonRequest({}))).body.detail).toBe('Request body is invalid: text (isString)');
  });

  it('is a wrong result when the server sends it', async () => {
    expect(await send('/sent')).toEqual({
      status: 200,
      body: [
        { kind: 'circle', radius: 1 },
        { kind: 'square', side_cm: 2 },
      ],
    });
    errors.length = 0;
    expect(await send('/sent/unknown')).toEqual({ status: 500, body: SERVER_ERROR });
    expect(errors).toEqual([
      expect.objectContaining({
        name: 'ResponseValidationError',
        message: 'The result of ShapeController.sentUnknown does not match its @ResponseSchema(): [1].kind (isIn)',
        errors: [{ property: '1', value: { kind: 'blob' }, children: [wrongKind('blob')] }],
      }),
    ]);

    // The option that leaves the values out of the errors holds for this one too.
    const hiding = await listen(
      create({
        controllers: [ShapeController],
        responseValidation: { validationError: { value: false } },
        errorFormatter,
      }),
    );
    try {
      errors.length = 0;
      await fetch(`${hiding.url}/shapes/sent/unknown`);
      expect(errors).toEqual([
        expect.objectContaining({ errors: [{ property: '1', children: [wrongKind()] }] }) as unknown,
      ]);
    } finally {
      await hiding.close();
    }
  });

  it('is an issue of the same place for a schema that toStandardSchema() makes of the class', async () => {
    const drawing = { title: 'a', canvas: { shapes: [{ kind: 'blob' }] } };

    expect(await send('/schema', jsonRequest(drawing))).toEqual({
      status: 400,
      body: problem(400, 'ParamSchemaError', expect.any(String), {
        errors: [
          {
            path: ['canvas', 'shapes', 0, 'kind'],
            message: 'kind must be one of the following values: circle, square',
          },
        ],
      }),
    });
  });
});
