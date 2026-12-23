import { TransformationError } from '@kken94/class-transformer';
import { ParamValidationError, type ParamMetadata } from '../../src';
import { errorOfTransformation } from '../../src/utils/transformation-error.util';

describe('the error of class-validator for a value that class-transformer refuses', () => {
  const body = { type: 'body' } as ParamMetadata;

  it('says which item of a list it is, with the name of the list, as the messages of the rules do', () => {
    const failure = errorOfTransformation(
      new TransformationError('must be short', { path: ['orders', 0, 'tags', 1] }),
      {
        orders: [{ tags: ['a', 'too long'] }],
      },
    );

    expect(failure).toEqual({
      property: 'orders',
      children: [
        {
          property: '0',
          children: [
            {
              property: 'tags',
              children: [
                {
                  property: '1',
                  value: 'too long',
                  children: [],
                  constraints: { transformation: 'tags[1] must be short' },
                },
              ],
            },
          ],
        },
      ],
    });
    expect(new ParamValidationError(body, [failure]).message).toBe(
      'Request body is invalid: orders[0].tags[1] (tags[1] must be short)',
    );
  });

  it('is about the whole value when no key leads to what is wrong', () => {
    // As the constructor of a class throws it.
    const failure = errorOfTransformation(new TransformationError('must be a trip'), { title: 'Italy' });

    expect(failure).toEqual({
      property: '',
      value: { title: 'Italy' },
      children: [],
      constraints: { transformation: 'The value must be a trip' },
    });
    expect(new ParamValidationError(body, [failure]).message).toBe('Request body is invalid: The value must be a trip');
  });
});
