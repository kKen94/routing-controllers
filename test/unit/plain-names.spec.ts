import { DiscriminatorError, Expose } from '@kken94/class-transformer';
import { IsInt, IsNullable, IsString } from '@kken94/class-validator';
import type { AnyClass } from '../../src';
import { discriminatorError } from '../../src/utils/discriminator-error.util';
import { plainNames } from '../../src/utils/plain-names.util';

// The names of the properties of a class in its plain objects, where two properties, or what every object inherits,
// could be taken for another.

describe('the names of a class in its plain objects', () => {
  it('give a key that two properties read to the first one', () => {
    class Paging {
      @Expose({ name: 'page' })
      @IsInt()
      first!: number;

      @Expose({ name: 'page' })
      @IsString()
      second!: string;
    }

    expect(plainNames('input').of(Paging).propertyAt(['page'])).toBe('first');
  });

  it('leave out of the validation a missing property that may be null, not one whose items may be', () => {
    class Post {
      @IsNullable()
      @IsString()
      title!: string | null;

      @IsNullable({ each: true })
      @IsString({ each: true })
      tags!: (string | null)[];
    }
    const properties = plainNames('output', { exposeNullFields: false }).validation.properties as (
      property: string,
      cls: AnyClass,
      object: object,
    ) => boolean;

    expect(properties('title', Post, new Post())).toBe(false);
    expect(properties('tags', Post, new Post())).toBe(true);
  });
});

describe('the error of a discriminator', () => {
  it('shows no value for a name that the object only inherits', () => {
    const error = Object.assign(Object.create(DiscriminatorError.prototype) as DiscriminatorError, {
      path: ['constructor'],
      names: ['circle'],
    });

    expect(discriminatorError(error, {})).not.toHaveProperty('value');
    expect(discriminatorError(error, { constructor: 'blob' })).toMatchObject({ value: 'blob' });
  });
});
