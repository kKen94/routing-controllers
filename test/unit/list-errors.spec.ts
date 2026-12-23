import { ValidationError } from '@kken94/class-validator';
import { errorsOfItems } from '../../src/driver/list-errors';

// The errors of a list whose items are validated one after the other: class-validator limits those of one validation,
// and here the limit holds for the list.

describe('the errors of the items of a list', () => {
  const failed = (property: string, children?: ValidationError[]): ValidationError =>
    Object.assign(new ValidationError(), {
      property,
      ...(children === undefined ? { constraints: { isString: 'wrong' } } : { children }),
    });

  it('are as many as maxErrors, counted as the values that failed, at any depth', async () => {
    const limits: unknown[] = [];

    const errors = await errorsOfItems(
      ['a', 'b', 'c', 'd'],
      { maxErrors: 4 },
      (item, { maxErrors }) => {
        limits.push(maxErrors);
        return Promise.resolve(item === 'b' ? [] : [failed('name'), failed('address', [failed('city')])]);
      },
      {},
    );

    expect(errors.map(({ property, value }) => [property, value])).toEqual([
      ['0', 'a'],
      ['2', 'c'],
    ]);
    // The next item gets what is left of the limit, and none is looked at once nothing is.
    expect(limits).toEqual([4, 2, 2]);
  });
});
