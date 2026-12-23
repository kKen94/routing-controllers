import { DiscriminatorError, TransformationError } from '@kken94/class-transformer';
import { ValidationError } from '@kken94/class-validator';
import { ownValue } from './own-value.util.js';

/**
 * The error of class-validator for a value that class-transformer refuses, at its place in the plain object. For a
 * discriminator that names no class it is the one that `@IsIn()` gives for a name that is not in its list; for what a
 * function of `@Transform()` refuses, its constraint is `transformation`.
 *
 * @param source - What class-transformer read, which gives the value of the error; undefined to leave it out.
 */
export function errorOfTransformation(error: TransformationError, source?: unknown): ValidationError {
  const { path, reason } = error;
  const [property = '', ...parents] = path.map(String).reverse();
  const value = path.map(String).reduce<unknown>(ownValue, source);
  // The place in the message starts at the last key that is a name, as in the messages of the rules: `tags[1]`.
  const named = path.slice(path.map(key => typeof key).lastIndexOf('string'));
  const { message } = new TransformationError(reason, { path: named });
  const failure: ValidationError = Object.assign(new ValidationError(), {
    property,
    ...(value !== undefined && { value }),
    children: [],
    constraints: { [error instanceof DiscriminatorError ? 'isIn' : 'transformation']: message },
  });
  return parents.reduce<ValidationError>(
    (child, key) => Object.assign(new ValidationError(), { property: key, children: [child] }),
    failure,
  );
}
