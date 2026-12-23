/**
 * A decimal number: an optional sign, digits, an optional fraction and an optional exponent. No blanks, no hexadecimal,
 * binary or octal prefixes, no `Infinity` and no `NaN`.
 */
const DECIMAL = /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/**
 * An integer in decimal digits, with an optional sign.
 */
const INTEGER = /^[+-]?\d+$/;

/**
 * A date-time of RFC 3339 (section 5.6): a full date, `T`, a full time and an offset, `Z` or `+hh:mm` or `-hh:mm`. The
 * `T` and the `Z` may be lowercase, as the RFC allows.
 */
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:[Zz]|([+-])(\d{2}):(\d{2}))$/;

/**
 * The number that a string holds, when it is a finite decimal number, such as `42`, `-1.5` or `1e3`: undefined for
 * anything else, a blank string, `0x10`, `Infinity` or `1e400` included. These are the numbers that class-transformer
 * converts.
 */
export function parseDecimal(text: string): number | undefined {
  if (!DECIMAL.test(text)) return undefined;
  const number = Number(text);
  return Number.isFinite(number) ? number : undefined;
}

/**
 * The bigint that a string holds in decimal digits, with an optional sign, such as `9007199254740993123`: undefined for
 * anything else, such as `''`, `0x1f`, `1.0` or `1e3`, some of which `BigInt()` reads. These are the strings that
 * class-transformer converts.
 */
export function parseBigInt(text: string): bigint | undefined {
  return INTEGER.test(text) ? BigInt(text) : undefined;
}

/**
 * The instant of a date-time of RFC 3339 with an offset, such as `2026-12-16T10:00:00Z` or
 * `2026-12-16T11:00:00.250+01:00`, whose fields are a real date and time: a month from 01 to 12, a day that the month
 * has, an hour up to 23 and minutes and seconds up to 59, which leaves leap seconds out. The fraction keeps its
 * milliseconds. Undefined for any other string, a date without a time or without an offset included, whose instant
 * would depend on the time zone of the server. These are the dates that class-transformer converts.
 */
export function parseDateTime(text: string): Date | undefined {
  const match = DATE_TIME.exec(text);
  if (match === null) return undefined;
  const field = (index: number): number => Number(match[index] ?? 0);
  const [year, month, day, hour, minute, second] = [
    field(1),
    field(2),
    field(3),
    field(4),
    field(5),
    field(6),
  ] as const;
  const milliseconds = Number(`${match[7] ?? ''}000`.slice(0, 3));
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, milliseconds);
  // A field out of its range, such as February 30 or 24:00, moves the date: its fields then differ from the text.
  const fieldsRoundTrip =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second;
  if (!fieldsRoundTrip || field(9) > 23 || field(10) > 59) return undefined;
  const offsetMinutes = (match[8] === '-' ? -1 : 1) * (field(9) * 60 + field(10));
  return new Date(date.getTime() - offsetMinutes * 60_000);
}
