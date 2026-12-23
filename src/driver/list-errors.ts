import { ValidationError, type ValidatorOptions } from '@kken94/class-validator';

/**
 * The `maxErrors` of class-validator by default, which counts within one validation: a list has one for each item.
 */
const MAX_ERRORS = 1000;

/**
 * The errors of a list whose items are validated one after the other: one for each wrong item, named by its position,
 * whose children are the errors of the item, as class-validator reports the items of a property. The `maxErrors` of the
 * options holds for the whole list: after that many failed values no further item is looked at.
 *
 * @param check - Gives the errors of an item, with the options for it.
 * @param first - The position of the first item, for a list that goes out one value at a time.
 * @param target - The list that the errors show as their target, when the options ask for it.
 */
export async function errorsOfItems(
  items: readonly unknown[],
  options: ValidatorOptions,
  check: (item: unknown, options: ValidatorOptions) => Promise<ValidationError[]>,
  { first = 0, target = items }: { first?: number; target?: readonly unknown[] },
): Promise<ValidationError[]> {
  const errors: ValidationError[] = [];
  let left = options.maxErrors ?? MAX_ERRORS;
  for (const [index, item] of items.entries()) {
    const children = await check(item, { ...options, maxErrors: left });
    if (children.length === 0) continue;
    const error = Object.assign(new ValidationError(), { property: String(first + index) });
    if (options.validationError?.target === true) error.target = target;
    if (options.validationError?.value !== false) error.value = item;
    error.children = children;
    errors.push(error);
    left -= failuresIn(children);
    if (left <= 0) break;
  }
  return errors;
}

/**
 * How many values failed, as class-validator counts them.
 */
function failuresIn(errors: readonly ValidationError[]): number {
  return errors.reduce(
    (count, { constraints, children = [] }) => count + (constraints === undefined ? 0 : 1) + failuresIn(children),
    0,
  );
}
