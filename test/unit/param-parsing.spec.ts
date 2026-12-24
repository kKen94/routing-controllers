import { plainToInstance } from '@kken94/class-transformer';
import * as fc from 'fast-check';
import {
  AnyClass,
  Get,
  getMetadataArgsStorage,
  HeaderParam,
  JsonController,
  ParamMetadata,
  ParamNormalizationError,
  QueryParam,
} from '../../src';
import { ActionParameterHandler } from '../../src/driver/action-parameter-handler';
import { ExpressDriver } from '../../src/express';
import { parseDateTime, parseDecimal } from '../../src/utils/strict-conversions.util';
import { defined } from '../utilities/defined';
import { actionsOf } from '../utilities/metadata';

// The parsing of the strings of the request, checked on generated values: each property holds for the hundred values
// that fast-check generates per run, and a failure prints the smallest value it found and the seed that repeats it.

/** The dates whose ISO string is a date-time of RFC 3339, with a year of four digits. */
const rfc3339Date = fc.date({
  min: new Date('0000-01-01T00:00:00.000Z'),
  max: new Date('9999-12-31T23:59:59.999Z'),
  noInvalidDate: true,
});

/** Strings near the grammar of decimal numbers, which random strings seldom are, and random strings. */
const numberLike = fc.oneof(
  fc.string(),
  fc.stringMatching(/^[ +-]?\d{0,4}(\.\d{0,4})?([eE][+-]?\d{0,4})?[ x_,]?$/),
  fc.double().map(String),
  fc.integer().map(number => `0x${Math.abs(number).toString(16)}`),
);

/** Strings near the grammar of RFC 3339 date-times, and random strings. */
const dateLike = fc.oneof(
  fc.string(),
  rfc3339Date.map(date => date.toISOString()),
  // A date-time with a character before it, or after it.
  fc
    .tuple(fc.constantFrom('', ' ', '1', 'x'), rfc3339Date, fc.constantFrom('', ' ', '1', 'x'))
    .map(([before, date, after]) => `${before}${date.toISOString()}${after}`),
  fc.stringMatching(/^\d{4}-\d{2}-\d{2}([Tt ]\d{2}:\d{2}:\d{2}(\.\d{1,4})?([Zz]|[+-]\d{2}:?\d{2})?)?$/),
);

/** Writes a number of minutes as the offset of a date-time of RFC 3339, such as `+05:30` or `-03:00`. */
function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const hours = String(Math.floor(Math.abs(minutes) / 60)).padStart(2, '0');
  return `${sign}${hours}:${String(Math.abs(minutes) % 60).padStart(2, '0')}`;
}

/** Writes a date as a date-time of RFC 3339 at an offset, which names the same instant. */
function atOffset(date: Date, minutes: number): string {
  const local = new Date(date.getTime() + minutes * 60_000).toISOString();
  return `${local.slice(0, -1)}${formatOffset(minutes)}`;
}

describe('the parsing of the strings of the request', () => {
  it('reads every finite number from the string that JavaScript writes for it', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true, noDefaultInfinity: true }), number => {
        // String(-0) is '0': the two are equal, though not the same.
        expect(parseDecimal(String(number)) === number).toBe(true);
      }),
    );
  });

  it('reads a number from a string only as class-transformer converts it', () => {
    fc.assert(
      fc.property(numberLike, text => {
        expect(parseDecimal(text) ?? text).toEqual(plainToInstance(Number, text));
      }),
    );
  });

  it('never reads a number that Number() reads otherwise', () => {
    fc.assert(
      fc.property(numberLike, text => {
        // Number() reads a number from every string that parseDecimal reads one from, or NaN, which equals itself here.
        expect(parseDecimal(text) ?? Number(text)).toBe(Number(text));
      }),
    );
  });

  it('reads every date back from its ISO string, and from the same instant at any offset', () => {
    fc.assert(
      fc.property(rfc3339Date, fc.integer({ min: -23 * 60 - 59, max: 23 * 60 + 59 }), (date, offset) => {
        expect(parseDateTime(date.toISOString())).toEqual(date);
        const shifted = new Date(date.getTime() + offset * 60_000);
        // A shift that leaves the years of four digits.
        fc.pre(shifted.getUTCFullYear() >= 0 && shifted.getUTCFullYear() <= 9999);
        expect(parseDateTime(atOffset(date, offset))).toEqual(date);
      }),
    );
  });

  it('reads a date from a string only as class-transformer converts it', () => {
    fc.assert(
      fc.property(dateLike, text => {
        expect(parseDateTime(text) ?? text).toEqual(plainToInstance(Date, text));
      }),
    );
  });
});

describe('the conversion of the strings of a query parameter or a header', () => {
  const handler = new ActionParameterHandler(new ExpressDriver());

  beforeEach(() => {
    getMetadataArgsStorage().reset();
  });

  /**
   * The parameter of a controller whose only action reads a query parameter of a type.
   */
  function queryParamOf(type: AnyClass): ParamMetadata {
    @JsonController()
    class ItemController {
      @Get('/items')
      list(@QueryParam('value', { type }) value: unknown): unknown {
        return value;
      }
    }
    return defined(actionsOf(ItemController)[0]?.params[0], 'The parameter');
  }

  /**
   * The parameter of a controller whose only action reads a header of a type.
   */
  function headerParamOf(type: AnyClass): ParamMetadata {
    @JsonController()
    class ItemController {
      @Get('/items')
      list(@HeaderParam('value', { type }) value: unknown): unknown {
        return value;
      }
    }
    return defined(actionsOf(ItemController)[0]?.params[0], 'The parameter');
  }

  /** A string that the server refuses with a 400 of the conversion. */
  const REFUSED = { refused: true };

  /**
   * What the server makes of a string for a parameter: the value, or a refusal. Any other error fails the test.
   */
  async function convert(param: ParamMetadata, text: string): Promise<{ value: unknown } | typeof REFUSED> {
    try {
      const request = { query: { value: text }, headers: { value: text } };
      return { value: await handler.handle({ request, response: {} }, param) };
    } catch (error) {
      if (error instanceof ParamNormalizationError) return REFUSED;
      throw error;
    }
  }

  it('gives a number parameter the number of a decimal string, and a 400 for any other string', async () => {
    const param = queryParamOf(Number);
    await fc.assert(
      fc.asyncProperty(numberLike, async text => {
        const number = parseDecimal(text);
        expect(await convert(param, text)).toEqual(number === undefined ? REFUSED : { value: number });
      }),
    );
  });

  it('gives a Date parameter the instant of a date-time, and a 400 for any other string', async () => {
    const param = queryParamOf(Date);
    await fc.assert(
      fc.asyncProperty(dateLike, async text => {
        const date = parseDateTime(text);
        expect(await convert(param, text)).toEqual(date === undefined ? REFUSED : { value: date });
      }),
    );
  });

  // In the query string, a name without a value, such as `?debug`, is a flag: its empty string is true.
  it('gives a boolean query parameter true or false for five strings only, and a 400 for any other', async () => {
    const param = queryParamOf(Boolean);
    const known: Record<string, boolean> = { true: true, '1': true, '': true, false: false, '0': false };
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.string(), fc.constantFrom(...Object.keys(known))), async text => {
        expect(await convert(param, text)).toEqual(Object.hasOwn(known, text) ? { value: known[text] } : REFUSED);
      }),
    );
  });

  it('gives a boolean header true or false for four strings only, and a 400 for any other, the empty one included', async () => {
    const param = headerParamOf(Boolean);
    const known: Record<string, boolean> = { true: true, '1': true, false: false, '0': false };
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.string(), fc.constantFrom('', ...Object.keys(known))), async text => {
        expect(await convert(param, text)).toEqual(Object.hasOwn(known, text) ? { value: known[text] } : REFUSED);
      }),
    );
  });

  it('gives a string parameter the string as it is', async () => {
    const param = queryParamOf(String);
    await fc.assert(
      fc.asyncProperty(fc.string(), async text => {
        expect(await convert(param, text)).toEqual({ value: text });
      }),
    );
  });
});
