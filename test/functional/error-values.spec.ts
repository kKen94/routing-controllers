import { Discriminator, Type } from '@kken94/class-transformer';
import { IsBigInt, IsInt, IsString, Min, type ValidationError } from '@kken94/class-validator';
import { Body, BodyParam, CookieParam, Get, JsonController, Post, QueryParam, QueryParams } from '../../src';
import type { ErrorFormatter, ParamValidationError } from '../../src';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { problem } from '../utilities/problems';
import { jsonRequest } from '../utilities/requests';

// The errors of a validation show the values that failed. Their body is JSON whatever these are: a bigint, which
// JSON.stringify() refuses, or a value nested so deep that writing it exhausts the stack.

@Discriminator({
  property: 'kind',
  subTypes: () => [{ name: 'circle', value: Circle }],
})
abstract class Shape {}

class Circle extends Shape {
  @IsInt()
  radius!: number;
}

@Discriminator({ property: 'kind', subTypes: () => [{ name: 'all', value: All }], fallback: () => Range })
abstract class Filter {}

class All extends Filter {
  @IsString()
  order!: string;
}

class Range extends Filter {
  @IsInt()
  limit!: number;
}

class After {
  @IsBigInt()
  @Min(10)
  id!: bigint;
}

class Payment {
  @Type(() => BigInt)
  @IsBigInt()
  @Min(1)
  amount: bigint = 0n;
}

@JsonController()
class ValueController {
  @Get('/after')
  after(@QueryParams() after: After): unknown {
    return after;
  }

  @Post('/payment')
  pay(@Body() payment: Payment): unknown {
    return payment;
  }

  @Post('/shape')
  shape(@Body() shape: Shape): unknown {
    return shape;
  }

  @Post('/shapes')
  shapes(@Body({ type: Circle, validate: { whitelist: true, forbidNonWhitelisted: true } }) shapes: Circle[]): unknown {
    return shapes;
  }

  @Post('/param')
  param(@BodyParam('shapes', { type: Circle }) shapes: Circle[]): unknown {
    return shapes;
  }

  @Get('/query')
  query(@QueryParam('shapes', { type: Circle }) shapes: Circle[]): unknown {
    return shapes;
  }

  @Get('/cookie')
  cookie(@CookieParam('shapes', { type: Shape, validate: false }) shapes: Shape[]): unknown {
    return shapes;
  }

  @Get('/filter')
  filter(@QueryParams() filter: Filter): unknown {
    return { ...filter, class: filter.constructor.name };
  }
}

/** Lists in lists, as text. */
function nested(levels: number): string {
  return '['.repeat(levels) + ']'.repeat(levels);
}

function jsonText(body: string): RequestInit {
  return { ...jsonRequest(undefined), body };
}

describe.each(drivers)('the values in the errors of a validation on %s', (_driver, create) => {
  const errors: ParamValidationError[] = [];
  const recording: ErrorFormatter = (error, _action, response) => {
    errors.push(error as ParamValidationError);
    return response;
  };
  const server = serve(() => create({ controllers: [ValueController], errorFormatter: recording }));

  beforeEach(() => {
    errors.length = 0;
  });

  describe('that are a bigint', () => {
    /** Writes the JSON of the body itself, as an application with a media type of its own does. */
    const errorFormatter: ErrorFormatter = (_error, _action, { status, body }) => ({
      status,
      headers: { 'Content-Type': 'application/vnd.api+json' },
      body: JSON.stringify({ errors: (body as { errors: unknown }).errors }),
    });
    const formatted = serve(() => create({ controllers: [ValueController], errorFormatter }));

    it.each([
      ['of a query', '/after?id=5', undefined, 'id', '5'],
      ['that is the default of the class', '/payment', jsonRequest({}), 'amount', '0'],
    ])(
      'are their text for an errorFormatter that writes JSON, for one %s',
      async (_kind, path, init, property, value) => {
        const response = await fetch(`${formatted.url}${path}`, init);
        expect(response.headers.get('content-type')).toContain('application/vnd.api+json');
        expect(await response.json()).toMatchObject({ errors: [{ property, value }] });
      },
    );

    it('stay a bigint in the error itself', async () => {
      await fetch(`${server.url}/after?id=5`);
      expect(errors[0]?.errors[0]?.value).toBe(5n);
    });
  });

  describe('that are nested too deep to be written', () => {
    const deep = nested(8000);

    it.each([
      ['a list as the body', '/shapes', deep, '0', 'unknownValue'],
      ['a list in a part of the body', '/param', `{"shapes":${deep}}`, '0', 'unknownValue'],
      ['a discriminator', '/shape', `{"kind":${deep}}`, 'kind', 'isIn'],
    ])('are left out of a 400, for %s', async (_kind, path, body, property, constraint) => {
      const response = await fetch(`${server.url}${path}`, jsonText(body));
      expect(response.status).toBe(400);
      const { name, errors: sent } = (await response.json()) as { name: string; errors: ValidationError[] };
      expect(name).toBe('ParamValidationError');
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ property });
      expect(sent[0]).not.toHaveProperty('value');
      expect(JSON.stringify(sent)).toContain(constraint);
    });

    it('are left out next to the other errors', async () => {
      const response = await fetch(`${server.url}/shapes`, jsonText(`[${deep},{"radius":1,"other":2}]`));
      const { errors: sent } = (await response.json()) as { errors: ValidationError[] };
      expect(sent[1]).toEqual({
        property: '1',
        children: [
          {
            property: 'other',
            constraints: { whitelistValidation: 'property other should not exist' },
            children: [],
          },
        ],
      });
    });

    it('are left out for a query too', async () => {
      expect((await fetch(`${server.url}/query?shapes=${nested(7000)}`)).status).toBe(400);
    });
  });

  it('stay out for the items of a list of cookies, though nothing asks for a validation', async () => {
    const cookie = `shapes=${encodeURIComponent('[{"kind":"secret-value"}]')}`;
    const response = await fetch(`${server.url}/cookie`, { headers: { cookie } });
    const constraints = { isIn: 'kind must be one of the following values: circle' };
    expect(await response.json()).toEqual(
      problem(400, 'ParamValidationError', 'Cookie "shapes" is invalid: [0].kind (isIn)', {
        errors: [{ property: '0', children: [{ property: 'kind', children: [], constraints }] }],
        paramName: 'shapes',
      }),
    );
  });

  it('are the instances of a list as its target', async () => {
    const targeting = { validationError: { target: true } };
    @JsonController()
    class TargetController {
      @Post('/')
      add(@Body({ type: Circle, validate: targeting }) circles: Circle[]): unknown {
        return circles;
      }
    }
    const { listen } = await import('../utilities/listen');
    const running = await listen(create({ controllers: [TargetController], errorFormatter: recording }));
    try {
      await fetch(running.url, jsonRequest([{ radius: 1 }, { radius: 'a' }]));
    } finally {
      await running.close();
    }
    const target = errors[0]?.errors[0]?.target as unknown[];
    expect(target.map(item => item instanceof Circle)).toEqual([true, true]);
  });
});

describe.each(drivers)('the strings of a query on %s', (_driver, create) => {
  const server = serve(() => create({ controllers: [ValueController] }));

  it.each(['?limit=5', '?limit=5&kind=other'])('are converted by the fallback class, for %s', async query => {
    expect(await (await fetch(`${server.url}/filter${query}`)).json()).toEqual({ limit: 5, class: 'Range' });
  });
});
