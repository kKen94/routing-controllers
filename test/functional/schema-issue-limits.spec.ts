import { plainToInstance, Type } from '@kken94/class-transformer';
import { IsString, toStandardSchema, ValidateNested } from '@kken94/class-validator';
import { Body, JsonController, ParamSchemaError, Post, type SchemaIssue, type StandardSchemaV1 } from '../../src';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';
import { standardSchema } from '../utilities/schemas';

// The validator of the schema option may be of any library, which decides how many issues it gives, and the path of each
// repeats the keys above it. So a small body could ask for a huge answer: an error response gives the first issues.

class Texts {
  @IsString({ each: true })
  texts!: string[];
}

class Library {
  @ValidateNested({ each: 'record' })
  @Type(() => Texts, { collection: Object })
  shelves!: Record<string, Texts>;
}

/**
 * An issue for each item of the lists of a library, or of a list.
 */
const byHand = standardSchema<never>(value => {
  const issues: StandardSchemaV1.Issue[] = [];
  const add = (path: PropertyKey[], items: unknown[]): void => {
    for (const index of items.keys()) issues.push({ path: [...path, index], message: 'is no text' });
  };
  if (Array.isArray(value)) add([], value);
  else {
    for (const [key, { texts }] of Object.entries((value as Library).shelves)) add(['shelves', key, 'texts'], texts);
  }
  return { issues };
});

/**
 * One issue for each number of a list: its message has that many characters.
 */
const ofLengths = standardSchema<never>(value => ({
  issues: (value as number[]).map((length, index) => ({ path: [index], message: 'x'.repeat(length) })),
}));

@JsonController()
class LibraryController {
  @Post('/class')
  ofClass(
    @Body({ schema: toStandardSchema(Library, { transform: plain => plainToInstance(Library, plain) }) })
    library: Library,
  ): unknown {
    return library;
  }

  @Post('/by-hand')
  byHand(@Body({ schema: byHand }) library: unknown): unknown {
    return library;
  }

  @Post('/lengths')
  lengths(@Body({ schema: ofLengths }) lengths: unknown): unknown {
    return lengths;
  }
}

describe.each(drivers)('the issues of an error response on %s', (_driver, create) => {
  const thrown: ParamSchemaError[] = [];
  const server = serve(() =>
    create({
      controllers: [LibraryController],
      errorFormatter: (error, _action, response) => {
        if (error instanceof ParamSchemaError) thrown.push(error);
        return response;
      },
    }),
  );
  beforeEach(() => {
    thrown.length = 0;
  });

  async function post(
    path: string,
    body: unknown,
  ): Promise<{ status: number; size: number; detail: string; errors: SchemaIssue[] }> {
    const response = await fetch(`${server.url}${path}`, jsonRequest(body));
    const text = await response.text();
    const { detail, errors } = JSON.parse(text) as { detail: string; errors: SchemaIssue[] };
    return { status: response.status, size: text.length, detail, errors };
  }

  it.each(['/class', '/by-hand'])('do not repeat a long key for each wrong item, from the schema at %s', async path => {
    const key = 'a'.repeat(100_000);
    const body = { shelves: { [key]: { texts: Array.from({ length: 1000 }, () => 0) } } };
    expect(JSON.stringify(body).length).toBeLessThan(102_400);

    const { status, size, detail, errors } = await post(path, body);

    expect(status).toBe(400);
    expect(size).toBeLessThan(400_000);
    // The first is whole, so that the client finds its value.
    expect(errors.map(error => error.path)).toEqual([['shelves', key, 'texts', 0]]);
    expect(detail).toMatch(/^Request body is invalid: shelves\.a{64}\.\.\.\.texts\[0\], .* and 990 more$/);
    // The errorFormatter has them all.
    expect(thrown[0]?.issues).toHaveLength(1000);
    expect(thrown[0]?.issues.at(-1)?.path).toEqual(['shelves', key, 'texts', 999]);
  });

  it('are the first thousand of a long list', async () => {
    const { status, detail, errors } = await post(
      '/by-hand',
      Array.from({ length: 50_000 }, () => 0),
    );

    expect(status).toBe(400);
    expect(errors).toHaveLength(1000);
    expect(errors.at(-1)).toEqual({ path: [999], message: 'is no text' });
    expect(detail).toMatch(/\[9\] and 49990 more$/);
    expect(thrown[0]?.issues).toHaveLength(50_000);
  });

  it('are whole, whatever their length: the first always, and the others while there is room', async () => {
    const lengthsOf = async (lengths: number[]): Promise<number[]> =>
      (await post('/lengths', lengths)).errors.map(({ message }) => message.length);

    expect(await lengthsOf([150_000, 1])).toEqual([150_000]);
    expect(await lengthsOf([40_000, 40_000, 40_000, 1])).toEqual([40_000, 40_000]);
    expect(await lengthsOf([1, 150_000, 1])).toEqual([1]);
    expect(await lengthsOf([10, 20, 30])).toEqual([10, 20, 30]);
    // Two issues of 100,000 characters in all, as JSON writes them, and of one more.
    expect(await lengthsOf([40_000, 59_984])).toEqual([40_000, 59_984]);
    expect(await lengthsOf([40_000, 59_985])).toEqual([40_000]);
  });
});
