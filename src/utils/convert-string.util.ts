import { ParamNormalizationError } from '../error/param-normalization-error.js';
import { ParameterParseJsonError } from '../error/parameter-parse-json-error.js';
import { parseBigInt, parseDateTime, parseDecimal } from './strict-conversions.util.js';

/**
 * Converts a string to a number, a bigint, a boolean or a Date, strictly: a number from a finite decimal number, such
 * as `42` or `-1.5e3`, a bigint from decimal digits with an optional sign, a boolean from `true`, `1`, `false` or `0`,
 * and a Date from a date-time of RFC 3339 with an offset, such as `2026-12-16T10:00:00Z`, whose fields are a real date and
 * time. The empty string is a boolean, true, only from the query string, where `?debug` is a flag.
 *
 * @param type - The name of the type in lowercase.
 * @param label - How the error names the value.
 * @throws ParamNormalizationError for anything else, a blank string, `0x10`, `Infinity` or a date without an offset
 * included.
 */
export function convertString(value: string, type: string, label: string, fromQuery: boolean): unknown {
  const converted = conversionOf(value, type, fromQuery);
  if (converted === undefined) throw new ParamNormalizationError(label, type);
  return converted;
}

function conversionOf(
  value: string,
  type: string,
  fromQuery: boolean,
): string | number | bigint | boolean | Date | undefined {
  switch (type) {
    case 'number':
      return parseDecimal(value);
    case 'bigint':
      return parseBigInt(value);
    case 'boolean':
      if (value === 'true' || value === '1' || (value === '' && fromQuery)) return true;
      return value === 'false' || value === '0' ? false : undefined;
    case 'date':
      return parseDateTime(value);
    default:
      return value;
  }
}

/**
 * Parses a string as JSON; any other value is kept.
 *
 * @param label - How the error names the value.
 * @throws ParameterParseJsonError when the string is no JSON.
 */
export function parseJson(value: unknown, label: string): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch (error) {
    throw new ParameterParseJsonError(label, { cause: error });
  }
}
