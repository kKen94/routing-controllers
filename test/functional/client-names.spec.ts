import { Discriminator, Exclude, Expose, snakeCaseNaming, Transform, Type } from '@kken94/class-transformer';
import {
  Allow,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Min,
  MinLength,
  ValidateNested,
  ValidateObject,
  type ValidationError,
} from '@kken94/class-validator';
import {
  Body,
  BodyParam,
  CookieParams,
  Get,
  HeaderParams,
  JsonController,
  Params,
  Post,
  QueryParam,
  QueryParams,
  type AnyClass,
  type BodyOptions,
  type RoutingControllersOptions,
} from '../../src';
import { drivers } from '../utilities/drivers';
import { listen, serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';

// The errors of a request have the names, the levels and the values of what the client sent, and not those of the
// instance that class-transformer makes of it.

interface Answer {
  status: number;
  body: any;
}

async function send(url: string, request?: RequestInit): Promise<Answer> {
  const response = await fetch(url, request);
  return { status: response.status, body: await response.json() };
}

/**
 * A controller whose action receives a body of the class, as an instance.
 */
function bodyController(type: AnyClass, options: BodyOptions = {}): AnyClass {
  @JsonController('/body')
  class BodyController {
    @Post('/')
    add(@Body({ type, ...options }) body: unknown): unknown {
      return { received: body };
    }
  }
  return BodyController;
}

class Address {
  @IsString()
  @Expose({ name: 'zip_code' })
  zipCode!: string;
}

describe.each(drivers)('the names of the client on %s', (_driver, create) => {
  /**
   * The answer to a body of a class, from a server of its own.
   */
  async function answerTo(
    type: AnyClass,
    body: unknown,
    options: RoutingControllersOptions = {},
    bodyOptions?: BodyOptions,
  ): Promise<Answer> {
    const server = await listen(create({ ...options, controllers: [bodyController(type, bodyOptions)] }));
    try {
      return await send(`${server.url}/body`, jsonRequest(body));
    } finally {
      await server.close();
    }
  }

  async function detailOf(...args: Parameters<typeof answerTo>): Promise<string> {
    const { status, body } = await answerTo(...args);
    if (status !== 400) throw new Error(`${String(status)} ${JSON.stringify(body)}`);
    return (body.detail as string).replace('Request body is invalid: ', '');
  }

  it('are in the detail, the messages and the errors, with the levels and the values that it sent', async () => {
    class NewUser {
      @IsString()
      @Expose({ name: 'first_name' })
      firstName!: string;

      @IsString()
      @Expose({ path: ['customer', 'name'] })
      customerName!: string;

      @ValidateNested({ each: true })
      @Type(() => Address)
      addresses!: Address[];
    }

    const { status, body } = await answerTo(NewUser, {
      first_name: 1,
      customer: { name: 2 },
      addresses: [{ zip_code: 5 }],
    });

    expect(status).toBe(400);
    expect(body.detail).toBe(
      'Request body is invalid: first_name (isString), customer.name (isString), addresses[0].zip_code (isString)',
    );
    expect(body.errors).toEqual([
      { property: 'first_name', value: 1, children: [], constraints: { isString: 'first_name must be a string' } },
      {
        property: 'customer',
        children: [
          { property: 'name', value: 2, children: [], constraints: { isString: 'customer.name must be a string' } },
        ],
      },
      {
        property: 'addresses',
        value: [{ zip_code: 5 }],
        children: [
          {
            property: '0',
            value: { zip_code: 5 },
            children: [
              { property: 'zip_code', value: 5, children: [], constraints: { isString: 'zip_code must be a string' } },
            ],
          },
        ],
      },
    ]);
  });

  describe('follow the options that made the instance', () => {
    class Product {
      @IsString()
      @Expose({ name: 'label', toPlainOnly: true })
      @Expose({ name: 'heading', groups: ['admin'] })
      @Expose({ name: 'title', toClassOnly: true })
      productName!: string;

      @IsInt()
      @Expose({ name: 'oldPrice', until: 2 })
      @Expose({ name: 'price', since: 2 })
      priceInCents!: number;
    }

    it('the names of the input, those of its groups and those of its version', async () => {
      expect(await detailOf(Product, {})).toBe('title (isString), oldPrice (isInt)');
      expect(await detailOf(Product, {}, { plainToInstanceOptions: { groups: ['admin'], version: 2 } })).toBe(
        'heading (isString), price (isInt)',
      );
      // The options of the result say nothing of the request.
      expect(await detailOf(Product, {}, { instanceToPlainOptions: { groups: ['admin'], version: 2 } })).toBe(
        'title (isString), oldPrice (isInt)',
      );
    });

    it('those of the transform option of the parameter in place of those of the server', async () => {
      expect(
        await detailOf(Product, {}, { plainToInstanceOptions: { version: 2 } }, { transform: { groups: ['admin'] } }),
      ).toBe('heading (isString), oldPrice (isInt)');
    });

    it('and a naming policy, which also names the keys that the whitelist refuses', async () => {
      class Account {
        @IsString()
        firstName!: string;

        @IsString()
        @Expose({ name: 'eMail' })
        mail!: string;
      }
      const options = {
        plainToInstanceOptions: { namingPolicy: snakeCaseNaming },
        validation: { whitelist: true, forbidNonWhitelisted: true },
      };

      const { body } = await answerTo(Account, { first_name: 1, eMail: 2, foo_bar: 3 }, options);

      expect(body.detail).toBe(
        'Request body is invalid: foo_bar (whitelistValidation), first_name (isString), eMail (isString)',
      );
      expect(body.errors[0]).toEqual({
        property: 'foo_bar',
        value: 3,
        constraints: { whitelistValidation: 'property foo_bar should not exist' },
      });
      // class-transformer leaves the name of the class out of the instance: it is refused as any other key.
      expect(await detailOf(Account, { first_name: 'Ada', eMail: 'a', firstName: 5 }, options)).toBe(
        'firstName (whitelistValidation)',
      );
    });

    it('unless the application gives a propertyPath of its own', async () => {
      const propertyPath = (property: string): string[] => [property];

      expect(await detailOf(Address, { zip_code: 5 }, { validation: { propertyPath } })).toBe('zipCode (isString)');
      expect(await detailOf(Address, { zip_code: 5 }, {}, { validate: { propertyPath } })).toBe('zipCode (isString)');
    });
  });

  describe('are those of each class of the value', () => {
    class Tagged {
      @IsString()
      @Expose({ name: 'tag_label' })
      tagLabel!: string;
    }
    class InheritedTag extends Tagged {}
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
      @Expose({ name: 'radius_cm' })
      radius!: number;
    }
    class Square extends Shape {
      @IsInt()
      @Expose({ name: 'side_cm' })
      side!: number;
    }

    class Everything {
      @ValidateNested()
      @Type(() => InheritedTag)
      nested!: InheritedTag;

      @ValidateNested({ each: true })
      @Type(() => Tagged)
      list!: Tagged[];

      @ValidateNested({ each: true })
      @Type(() => Tagged)
      someSet!: Set<Tagged>;

      @ValidateNested({ each: true })
      @Type(() => Tagged)
      someMap!: Map<string, Tagged>;

      @ValidateNested({ each: 'record' })
      @Type(() => Tagged, { collection: Object })
      someRecord!: Record<string, Tagged>;

      @ValidateNested({ each: true })
      @Type(() => Shape)
      shapes!: Shape[];

      @Allow()
      anyData!: unknown;
    }
    const wrong = {
      nested: { tag_label: 1 },
      list: [{ tag_label: 'a' }, { tag_label: 2 }],
      some_set: [{ tag_label: 3 }],
      some_map: { firstKey: { tag_label: 4 } },
      some_record: { secondKey: { tag_label: 5 } },
      shapes: [
        { kind: 'square', side_cm: 'a' },
        { kind: 'circle', radius_cm: 'b' },
      ],
      any_data: { notAName: { alsoNone: 1 } },
    };

    it('while the keys of Maps, of records and of plain objects are data, which no policy names', async () => {
      const { body } = await answerTo(Everything, wrong, { plainToInstanceOptions: { namingPolicy: snakeCaseNaming } });

      expect(body.detail).toBe(
        'Request body is invalid: nested.tag_label (isString), list[1].tag_label (isString), ' +
          'some_set[0].tag_label (isString), some_map.firstKey.tag_label (isString), ' +
          'some_record.secondKey.tag_label (isString), shapes[0].side_cm (isInt), shapes[1].radius_cm (isInt)',
      );
    });

    it('and the values are what the client sent, not a Set, a Map or an instance', async () => {
      const { body } = await answerTo(Everything, wrong, { plainToInstanceOptions: { namingPolicy: snakeCaseNaming } });

      const errors = body.errors as ValidationError[];
      expect(Object.fromEntries(errors.map(({ property, value }) => [property, value]))).toEqual({
        nested: wrong.nested,
        list: wrong.list,
        some_set: wrong.some_set,
        some_map: wrong.some_map,
        some_record: wrong.some_record,
        shapes: wrong.shapes,
      });
      const inMap = errors[3]?.children?.[0];
      expect([inMap?.property, inMap?.value]).toEqual(['firstKey', { tag_label: 4 }]);
      expect(inMap?.children?.[0]).toEqual({
        property: 'tag_label',
        value: 4,
        children: [],
        constraints: { isString: 'tag_label must be a string' },
      });
    });
  });

  describe('of a value', () => {
    class Numbers {
      @IsInt({ each: true })
      @Type(() => Object)
      values!: Set<unknown>;
    }

    it('look up the items of a Set among the distinct values of the list', async () => {
      const { body } = await answerTo(Numbers, { values: [1, 1, 2, 'c'] });

      expect(body.detail).toBe('Request body is invalid: values[2] (isInt)');
      expect(body.errors[0].value).toEqual([1, 1, 2, 'c']);
      expect(body.errors[0].children[0]).toMatchObject({
        property: '2',
        value: 'c',
        constraints: { isInt: 'values[2] must be an integer number' },
      });
    });

    it('are those of the list that the client sent, not the ones that the types made of them', async () => {
      class Sizes {
        @IsInt({ each: true })
        @Type(() => Number)
        sizes!: Set<number>;
      }

      const [{ body: distinct }, { body: repeated }] = [
        await answerTo(Sizes, { sizes: ['1.5', '2'] }),
        await answerTo(Sizes, { sizes: ['1', '1', '2.5'] }),
      ];

      expect(distinct.errors[0].children).toMatchObject([{ property: '0', value: '1.5' }]);
      expect(repeated.errors[0].children).toMatchObject([{ property: '1', value: '2.5' }]);
    });

    it('leave the validated value where a transform merged or left out items, which nothing can match', async () => {
      class Merged {
        @IsInt({ each: true })
        @Transform(({ value }: { value: unknown }) =>
          Array.isArray(value) ? new Set(value.map(item => String(item).trim())) : value,
        )
        merged!: Set<string>;

        @IsInt({ each: true })
        @Transform(({ value }: { value: unknown }) =>
          Array.isArray(value) ? value.filter(item => item !== null).map(String) : value,
        )
        filtered!: string[];
      }

      const { body } = await answerTo(Merged, { merged: ['a', ' a', 'b'], filtered: [null, 'c'] });

      expect(body.errors[0].value).toEqual(['a', ' a', 'b']);
      expect(body.errors[0].children.map(({ value }: ValidationError) => value)).toEqual(['a', 'b']);
      expect(body.errors[1].children[0]).toMatchObject({ property: '0', value: 'c' });
    });

    it('leave the default of the class, which the client did not send', async () => {
      class Page {
        @IsInt()
        @Min(1)
        @Expose({ name: 'page_size' })
        pageSize = 0;
      }

      expect((await answerTo(Page, {})).body.errors).toEqual([
        {
          property: 'page_size',
          value: 0,
          children: [],
          constraints: { min: 'page_size must not be less than 1' },
        },
      ]);
    });

    it('give an error about the object itself the whole object, and leave the instance as the target', async () => {
      @ValidateObject({ validate: (range: Range) => range.from < range.to }, { name: 'isOrdered' })
      class Range {
        @IsInt()
        @Expose({ name: 'from_day' })
        from!: number;

        @IsInt()
        @Expose({ name: 'to_day' })
        to!: number;
      }
      const sent = { from_day: 3, to_day: 1 };

      const { body } = await answerTo(Range, sent, { validation: { validationError: { target: true } } });

      expect(body.errors).toHaveLength(1);
      expect(body.errors[0]).toMatchObject({ property: '', value: sent, target: { from: 3, to: 1 } });
    });

    it('are own values: what every object inherits is none of them', async () => {
      class Named {
        @IsString()
        @Expose({ path: ['toString', 'name'] })
        name!: string;
      }

      expect((await answerTo(Named, {})).body.errors).toEqual([
        {
          property: 'toString',
          children: [{ property: 'name', children: [], constraints: { isString: 'toString.name must be a string' } }],
        },
      ]);
    });
  });

  describe('of a property that the input never fills', () => {
    class Item {
      @Exclude({ toClassOnly: true })
      @IsInt()
      id!: number;

      @Expose({ groups: ['admin'] })
      @IsString()
      note!: string;

      @IsString()
      title!: string;
    }

    it('are in no error: its rules do not run, and nothing of the request reaches it', async () => {
      expect(await answerTo(Item, { id: 5, note: 6, title: 'a' })).toEqual({
        status: 200,
        body: { received: { title: 'a' } },
      });
      expect(await detailOf(Item, { id: 5 }, { plainToInstanceOptions: { groups: ['admin'] } })).toBe(
        'note (isString), title (isString)',
      );
    });

    it('are those of the class when the application asks for its rules', async () => {
      const properties = (): boolean => true;

      expect(await detailOf(Item, { title: 'a' }, { validation: { properties } })).toBe('id (isInt), note (isString)');
      expect(await detailOf(Item, { title: 'a' }, {}, { validate: { properties } })).toBe(
        'id (isInt), note (isString)',
      );
    });
  });

  it('are in the errors of every parameter with a class, with the position of an item', async () => {
    @JsonController('/addresses')
    class AddressController {
      @Get('/params/:zip_code')
      params(@Params() address: LongZip): string {
        return address.zipCode;
      }

      @Get('/query')
      query(@QueryParams() address: LongZip): string {
        return address.zipCode;
      }

      @Get('/headers')
      headers(@HeaderParams() address: LongZip): string {
        return address.zipCode;
      }

      @Get('/cookies')
      cookies(@CookieParams() address: LongZip): string {
        return address.zipCode;
      }

      @Get('/one')
      one(@QueryParam('address') address: LongZip): string {
        return address.zipCode;
      }

      @Post('/member')
      member(@BodyParam('address') address: LongZip): string {
        return address.zipCode;
      }

      @Post('/list')
      list(@Body({ type: LongZip }) addresses: LongZip[]): string {
        return addresses.map(({ zipCode }) => zipCode).join();
      }
    }
    const server = await listen(create({ controllers: [AddressController] }));
    try {
      const at = (path: string): string => `${server.url}/addresses/${path}`;
      const wrong = 'zip_code (minLength)';
      const answers = await Promise.all([
        send(at('params/a')),
        send(at('query?zip_code=a')),
        send(at('headers'), { headers: { zip_code: 'a' } }),
        send(at('cookies'), { headers: { cookie: 'zip_code=a' } }),
        send(at('one?address={"zip_code":"a"}')),
        send(at('member'), jsonRequest({ address: { zip_code: 'a' } })),
        send(at('list'), jsonRequest([{ zip_code: 'abcde' }, { zip_code: 'a' }])),
      ]);

      expect(answers.map(({ body }) => (body.detail as string).replace(/^.* invalid: /, ''))).toEqual([
        ...Array.from({ length: 6 }, () => wrong),
        `[1].${wrong}`,
      ]);
      // The headers and the cookies hide their values, and an error without a value gets none from the client.
      expect(answers.map(({ body }) => 'value' in body.errors[0])).toEqual([
        true,
        true,
        false,
        false,
        true,
        true,
        true,
      ]);
      expect(answers[6]?.body.errors[0]).toMatchObject({ property: '1', value: { zip_code: 'a' } });
    } finally {
      await server.close();
    }
  });

  describe('of the strings that a query, headers, cookies and the route give', () => {
    class Filter {
      @IsOptional()
      @IsInt()
      @Expose({ name: 'page_size' })
      pageSize?: number;

      @IsOptional()
      @IsInt()
      @Expose({ path: ['page', 'size'] })
      nestedSize?: number;

      @IsOptional()
      @IsInt()
      @Expose({ path: ['page', 'number'] })
      nestedNumber?: number;

      @IsOptional()
      @IsInt()
      @Expose({ name: 'page[limit]' })
      limit?: number;

      // The place of this one is inside that of the size.
      @IsOptional()
      @IsString()
      @Expose({ path: ['page', 'size', 'unit'] })
      unit?: string;
    }
    class Policy {
      @IsOptional()
      @IsInt()
      pageSize?: number;

      @IsOptional()
      @IsInt()
      userID?: number;

      // Neither a rule nor @Expose(): the policy alone gives its name.
      showAll?: boolean;
    }
    class Inherited {
      @IsInt()
      @Expose({ path: ['toString', 'size'] })
      size!: number;
    }
    class Range {
      @IsInt()
      @Expose({ name: 'day' })
      from!: number;

      @IsInt()
      @Expose({ name: 'day' })
      to!: number;
    }

    @JsonController('/filters')
    class FilterController {
      @Get('/query')
      query(@QueryParams() filter: Filter): unknown {
        return { ...filter };
      }

      @Get('/headers')
      headers(@HeaderParams() filter: Filter): unknown {
        return { pageSize: filter.pageSize };
      }

      @Get('/cookies')
      cookies(@CookieParams() filter: Filter): unknown {
        return { pageSize: filter.pageSize };
      }

      @Get('/params/:page_size')
      params(@Params() filter: Filter): unknown {
        return { pageSize: filter.pageSize };
      }

      @Get('/policy')
      policy(@QueryParams() filter: Policy): unknown {
        return { ...filter };
      }

      @Get('/range')
      range(@QueryParams() range: Range): unknown {
        return { ...range };
      }

      @Get('/inherited')
      inherited(@QueryParams() names: Inherited): unknown {
        return { ...names };
      }
    }

    const server = serve(() => create({ controllers: [FilterController] }));
    const get = (path: string, request?: RequestInit): Promise<Answer> =>
      send(`${server.url}/filters/${path}`, request);

    it('convert them to the type of the property at their place', async () => {
      const converted = { status: 200, body: { pageSize: 5 } };

      expect(await get('query?page_size=5')).toEqual(converted);
      expect(await get('headers', { headers: { page_size: '5' } })).toEqual(converted);
      expect(await get('cookies', { headers: { cookie: 'page_size=5' } })).toEqual(converted);
      expect(await get('params/5')).toEqual(converted);
      expect((await get('query?page_size=0.5')).body.errors).toEqual([
        {
          property: 'page_size',
          value: 0.5,
          children: [],
          constraints: { isInt: 'page_size must be an integer number' },
        },
      ]);
    });

    it('convert one that two properties take, which both receive', async () => {
      expect(await get('range?day=5')).toEqual({ status: 200, body: { from: 5, to: 5 } });
    });

    it('are named by the class without class-transformer, which nothing else then reads', async () => {
      @JsonController('/raw')
      class RawController {
        @Get('/')
        list(@QueryParams({ validate: false }) filter: Filter): unknown {
          return filter;
        }
      }
      const app = await listen(create({ controllers: [RawController], classTransformer: false }));
      try {
        // The key __proto__ is one of the others, not the prototype of the value.
        const response = await fetch(`${app.url}/raw?pageSize=5&page_size=5&__proto__=a&__proto__=b`);
        expect(await response.text()).toBe('{"pageSize":5,"page_size":"5","__proto__":["a","b"]}');
      } finally {
        await app.close();
      }
    });

    it('put a key such as page[size] at the place that it names', async () => {
      expect(await get('query?page[size]=5&page[number]=2')).toEqual({
        status: 200,
        body: { nestedSize: 5, nestedNumber: 2 },
      });
      // A name written with brackets stays the name of its key.
      expect(await get('query?page[limit]=7')).toEqual({ status: 200, body: { limit: 7 } });
      expect((await get('query?page[size]=0.5')).body.detail).toBe('Query string is invalid: page.size (isInt)');
    });

    it('leave a key whose place something else holds, and one that names no property', async () => {
      expect(await get('query?page=1&page[size]=5')).toEqual({ status: 200, body: { 'page[size]': '5' } });
      expect(await get('query?page[size]=5&page[size][unit]=kb')).toEqual({
        status: 200,
        body: { nestedSize: 5, 'page[size][unit]': 'kb' },
      });
      expect((await get('query?page[size][unit]=kb&page[size]=5')).body.detail).toBe(
        'Query string is invalid: page.size (isInt)',
      );
      expect(await get('query?other[size]=5&pageSize=6')).toEqual({ status: 200, body: { 'other[size]': '5' } });
      expect((await get('query?__proto__[size]=5')).status).toBe(200);
      expect(({} as Record<string, unknown>).size).toBeUndefined();
    });

    it('are keys of the request alone, whatever name of every object they have', async () => {
      // A list as the prototype of the values would make a list of them.
      const wrong = await get('query?__proto__=a&__proto__=b&page_size=0.5');
      expect(wrong.body.detail).toBe('Query string is invalid: page_size (isInt)');
      expect(await get('query?__proto__=a&__proto__=b&page_size=5')).toEqual({ status: 200, body: { pageSize: 5 } });
      expect(await get('inherited?toString[size]=5')).toEqual({ status: 200, body: { size: 5 } });
    });

    it('name the string that cannot be converted by its keys', async () => {
      expect((await get('query?page_size=a')).body.detail).toBe(
        'Given parameter page_size is invalid: its value cannot be parsed into number.',
      );
      expect((await get('query?page[size]=a')).body.detail).toBe(
        'Given parameter page.size is invalid: its value cannot be parsed into number.',
      );
    });

    it.each([
      ['a policy of both directions', snakeCaseNaming],
      ['a policy that only names the output', { toPlain: (name: string) => snakeCaseNaming.toPlain(name) }],
    ])('with %s', async (_name, namingPolicy) => {
      const app = await listen(create({ controllers: [FilterController], plainToInstanceOptions: { namingPolicy } }));
      try {
        const query = (search: string): Promise<Answer> => send(`${app.url}/filters/policy?${search}`);

        expect(await query('page_size=5&user_id=7')).toEqual({ status: 200, body: { pageSize: 5, userID: 7 } });
        expect((await query('page_size=0.5&user_id=0.7')).body.detail).toBe(
          'Query string is invalid: page_size (isInt), user_id (isInt)',
        );
        // The names of the class are no names of the client, and one that a client makes up breaks nothing.
        expect((await query('userId=1&pageSize=a')).status).toBe(200);
      } finally {
        await app.close();
      }
    });
  });

  describe('of a list of many wrong items', () => {
    class Item {
      @IsString()
      @MinLength(1)
      name!: string;

      @IsArray()
      parts!: unknown[];
    }
    const items = Array.from({ length: 33_000 }, () => ({}));

    it('stop at the limit of class-validator for the whole list', async () => {
      const { status, body } = await answerTo(Item, items, {}, { isArray: true });

      expect(status).toBe(400);
      // Two wrong values for each item.
      expect(body.errors).toHaveLength(500);
      expect(JSON.stringify(body).length).toBeLessThan(200_000);
    });

    it('take the maxErrors of the application, and leave a wrong one to class-validator', async () => {
      expect((await answerTo(Item, items, { validation: { maxErrors: 3 } }, { isArray: true })).body.errors).toEqual([
        expect.objectContaining({ property: '0' }),
        expect.objectContaining({ property: '1' }),
      ]);
      expect((await answerTo(Item, items, { validation: { maxErrors: 0 } }, { isArray: true })).status).toBe(500);
    });
  });
});

class LongZip {
  @MinLength(5)
  @Expose({ name: 'zip_code' })
  zipCode!: string;
}
