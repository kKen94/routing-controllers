import type { DiscriminatorError } from '@kken94/class-transformer';
import { ValidationError } from '@kken94/class-validator';
import { ownValue } from './own-value.util.js';

/**
 * The error of class-validator for a value whose discriminator names no class, at its place in the plain object: the
 * same that `@IsIn()` gives for a name that is not in its list.
 *
 * @param source - What class-transformer read, which gives the value of the error; undefined to leave it out.
 */
export function discriminatorError({ path, names }: DiscriminatorError, source?: unknown): ValidationError {
  const keys = path.map(String);
  const property = String(keys.at(-1));
  const value = keys.reduce<unknown>(ownValue, source);
  let error: ValidationError = Object.assign(new ValidationError(), {
    property,
    ...(value !== undefined && { value }),
    children: [],
    constraints: { isIn: `${property} must be one of the following values: ${names.join(', ')}` },
  });
  for (const key of keys.slice(0, -1).reverse()) {
    error = Object.assign(new ValidationError(), { property: key, children: [error] });
  }
  return error;
}
