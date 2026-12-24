import { Type } from '@kken94/class-transformer';
import {
  Allow,
  AnyOf,
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from '@kken94/class-validator';
import express from 'express';
import {
  Body,
  BodyParam,
  CookieParams,
  Get,
  HeaderParams,
  JsonController,
  Middleware,
  Params,
  Post,
  QueryParams,
  UploadedFile,
} from '../../src';
import type { ExpressMiddlewareInterface } from '../../src/express';
import { uploadDrivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';

// A query, a header, a cookie and a form cannot tell one value from a list with one item: a single string becomes a list
// where the class expects one. JSON has lists, so in JSON a string is refused.

/**
 * The lists that a declared type tells, as TypeScript emits it.
 */
class DeclaredLists {
  @Allow()
  array?: string[];

  @Allow()
  @Type(() => String)
  set?: Set<string>;
}

/**
 * The lists that a rule tells, whose properties have no emitted type, as those that a decorator gets by hand.
 */
class RuledLists {
  @IsOptional()
  @IsString()
  text?: string;

  declare each?: string[];
  declare list?: string[];
}
for (const property of ['each', 'list']) IsOptional()(RuledLists.prototype, property);
IsString({ each: true })(RuledLists.prototype, 'each');
IsArray()(RuledLists.prototype, 'list');

class NestedTags {
  @IsOptional()
  @IsArray()
  tags?: unknown;
}

class OtherValues {
  @IsOptional()
  @IsString()
  text?: string;

  // The declared type of a union is Object, whose strings are JSON without this rule.
  @IsOptional()
  @AnyOf([IsString(), [IsArray(), IsString({ each: true })]])
  textOrList?: string | string[];

  // That of a union of lists is Array.
  @IsOptional()
  @AnyOf([
    [IsArray(), IsIn(['any'], { each: true })],
    [IsArray(), IsUUID(4, { each: true })],
  ])
  lists?: 'any'[] | string[];

  @IsOptional()
  @IsObject()
  json?: object;

  // The rule is about the entries of a Map, which a string gives as JSON.
  @IsOptional()
  @IsInt({ each: true })
  @Type(() => Number)
  map?: Map<string, number>;

  @IsOptional()
  @ValidateNested()
  @Type(() => NestedTags)
  nested?: NestedTags;

  @IsOptional()
  @IsInt()
  count?: number;

  @IsOptional()
  @IsInt()
  @Type(() => Number)
  typedCount?: number;
}

// Lets a JSON action take forms on Koa. On Express a middleware parses them, below.
const FORMS = { options: { enableTypes: ['json', 'form'] } };

@JsonController('/declared')
class DeclaredController {
  @Get('/query')
  query(@QueryParams() lists: DeclaredLists): unknown {
    return lists;
  }

  @Get('/headers')
  headers(@HeaderParams() { array, set }: DeclaredLists): unknown {
    return { array, set };
  }

  @Get('/cookies')
  cookies(@CookieParams() lists: DeclaredLists): unknown {
    return lists;
  }

  @Get('/params/:array/:set')
  params(@Params() lists: DeclaredLists): unknown {
    return lists;
  }

  @Post('/body')
  body(@Body(FORMS) lists: DeclaredLists): unknown {
    return lists;
  }

  @Post('/upload')
  upload(@Body() lists: DeclaredLists, @UploadedFile('file') file: unknown): unknown {
    return { ...lists, file };
  }
}

@JsonController('/ruled')
class RuledController {
  @Get('/query')
  query(@QueryParams() lists: RuledLists): unknown {
    return lists;
  }

  @Get('/headers')
  headers(@HeaderParams() { each, list }: RuledLists): unknown {
    return { each, list };
  }

  @Get('/cookies')
  cookies(@CookieParams() lists: RuledLists): unknown {
    return lists;
  }

  @Get('/params/:each/:list')
  params(@Params() lists: RuledLists): unknown {
    return lists;
  }

  @Post('/body')
  body(@Body(FORMS) lists: RuledLists): unknown {
    return lists;
  }

  @Post('/upload')
  upload(@Body() lists: RuledLists, @UploadedFile('file') file: unknown): unknown {
    return { ...lists, file };
  }
}

@JsonController('/others')
class OthersController {
  @Get('/')
  query(@QueryParams() values: OtherValues): unknown {
    return { ...values, map: values.map && [...values.map] };
  }

  @Post('/')
  body(@Body(FORMS) values: OtherValues): unknown {
    return values;
  }

  @Post('/nested')
  nested(@BodyParam('nested', FORMS) nested: NestedTags): unknown {
    return { nested };
  }
}

@Middleware({ type: 'before' })
class FormParser implements ExpressMiddlewareInterface {
  use(request: express.Request, response: express.Response, next: express.NextFunction): void {
    express.urlencoded({ extended: true })(request, response, next);
  }
}

describe.each(uploadDrivers)('a single value where the class expects a list on %s', (driver, create) => {
  const server = serve(() =>
    create({
      controllers: [DeclaredController, RuledController, OthersController],
      middlewares: driver === 'express' ? [FormParser] : [],
    }),
  );

  async function send(path: string, request?: RequestInit): Promise<{ status: number; body: any }> {
    const response = await fetch(`${server.url}${path}`, request);
    return { status: response.status, body: await response.json() };
  }

  /** The names of the two lists of a class, and the path of its controller. */
  const classes: [name: string, path: string, first: string, second: string][] = [
    ['the declared type, Array or Set', '/declared', 'array', 'set'],
    ['a rule, with each: true or @IsArray(), without an emitted type', '/ruled', 'each', 'list'],
  ];

  describe.each(classes)('by %s', (_name, path, first, second) => {
    const one = { status: 200, body: { [first]: ['a'], [second]: ['b'] } };
    const two = { status: 200, body: { [first]: ['a', 'b'], [second]: ['c', 'd'] } };
    const pairs = [
      [first, 'a'],
      [first, 'b'],
      [second, 'c'],
      [second, 'd'],
    ] as [string, string][];

    function multipart(fields: [string, string][]): RequestInit {
      const body = new FormData();
      for (const [name, value] of fields) body.append(name, value);
      return { method: 'POST', body };
    }

    it('is a list of one in a query, and two values are two items', async () => {
      expect(await send(`${path}/query?${first}=a&${second}=b`)).toEqual(one);
      expect(await send(`${path}/query?${new URLSearchParams(pairs).toString()}`)).toEqual(two);
    });

    it('is a list of one in headers, cookies and route parameters', async () => {
      expect(await send(`${path}/headers`, { headers: { [first]: 'a', [second]: 'b' } })).toEqual(one);
      expect(await send(`${path}/cookies`, { headers: { cookie: `${first}=a; ${second}=b` } })).toEqual(one);
      expect(await send(`${path}/params/a/b`)).toEqual(one);
    });

    it('is a list of one in a form, urlencoded or multipart, and two values are two items', async () => {
      const single = { [first]: 'a', [second]: 'b' };

      expect(await send(`${path}/body`, { method: 'POST', body: new URLSearchParams(single) })).toEqual(one);
      expect(await send(`${path}/body`, { method: 'POST', body: new URLSearchParams(pairs) })).toEqual(two);
      expect(await send(`${path}/upload`, multipart(Object.entries(single)))).toEqual(one);
      expect(await send(`${path}/upload`, multipart(pairs))).toEqual(two);
    });
  });

  it('is no list in JSON, which has lists', async () => {
    const wrong = await send('/ruled/body', jsonRequest({ each: 'a', list: 'b' }));

    expect(wrong.body.detail).toBe('Request body is invalid: each (isArray), list (isArray)');
    expect(wrong.body.errors[0]).toMatchObject({ value: 'a', constraints: { isArray: 'each must be an array' } });
    // Without a rule about the list, the string reaches the action as it came.
    expect(await send('/declared/body', jsonRequest({ array: 'a', set: 'b' }))).toEqual({
      status: 200,
      body: { array: 'a', set: 'b' },
    });
  });

  it('stays a string where the class expects one, or where a rule takes both', async () => {
    expect(await send('/others?text=a&textOrList=b')).toEqual({ status: 200, body: { text: 'a', textOrList: 'b' } });
    expect(await send('/others?textOrList=["b"]')).toEqual({ status: 200, body: { textOrList: '["b"]' } });
    expect(await send('/others?textOrList=b&textOrList=c')).toEqual({ status: 200, body: { textOrList: ['b', 'c'] } });
    const body = new URLSearchParams({ text: 'a', textOrList: 'b' });
    expect(await send('/others', { method: 'POST', body })).toEqual({
      status: 200,
      body: { text: 'a', textOrList: 'b' },
    });
  });

  it('is a list of one where a rule takes several lists', async () => {
    expect(await send('/others?lists=any')).toEqual({ status: 200, body: { lists: ['any'] } });
    expect((await send('/others?lists=none')).body.detail).toBe('Query string is invalid: lists (anyOf)');
  });

  it('is still read as JSON for an object, and for a Map, whose entries the rule is about', async () => {
    const query = new URLSearchParams({ json: '{"a":1}', map: '{"a":1,"b":2}' });

    expect(await send(`/others?${query.toString()}`)).toEqual({
      status: 200,
      body: {
        json: { a: 1 },
        map: [
          ['a', 1],
          ['b', 2],
        ],
      },
    });
  });

  it('stays a string in a form where the class expects a number, unless @Type() converts it', async () => {
    const form = (search: string): Promise<{ status: number; body: any }> =>
      send('/others', { method: 'POST', body: new URLSearchParams(search) });

    expect((await form('count=5')).body.errors).toEqual([
      { property: 'count', value: '5', children: [], constraints: { isInt: 'count must be an integer number' } },
    ]);
    expect(await form('typedCount=5')).toEqual({ status: 200, body: { typedCount: 5 } });
    // A query converts both.
    expect(await send('/others?count=5&typedCount=5')).toEqual({ status: 200, body: { count: 5, typedCount: 5 } });
  });

  it('is left as it is inside the objects of a form, which have a way to write a list', async () => {
    const form = (search: string): Promise<{ status: number; body: any }> =>
      send('/others', { method: 'POST', body: new URLSearchParams(search) });

    expect(await form('nested[tags][]=a')).toEqual({ status: 200, body: { nested: { tags: ['a'] } } });
    expect((await form('nested[tags]=a')).body.detail).toBe('Request body is invalid: nested.tags (isArray)');
    // An object that a @BodyParam() reads is inside the form too.
    const body = new URLSearchParams('nested[tags]=a');
    expect((await send('/others/nested', { method: 'POST', body })).body.detail).toBe(
      'Body parameter "nested" is invalid: tags (isArray)',
    );
  });
});
