import { DiscriminatorError, Exclude, Expose, snakeCaseNaming } from '@kken94/class-transformer';
import type { ClassTransformOptions } from '@kken94/class-transformer';
import { IsInt, IsNullable, IsString } from '@kken94/class-validator';
import type { AnyClass } from '../../src';
import { errorOfTransformation } from '../../src/utils/transformation-error.util';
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

  it('find a property without a decorator by its name, or by the one that the policy gives it', () => {
    class Paging {
      pageSize!: number;
    }
    const own = plainNames('input').of(Paging);
    const named = plainNames('input', { namingPolicy: snakeCaseNaming }).of(Paging);

    expect([own.propertyAt(['pageSize']), own.propertyAt(['pageSize', 'max'])]).toEqual(['pageSize', undefined]);
    expect([named.propertyAt(['page_size']), named.propertyAt(['pageSize'])]).toEqual(['pageSize', undefined]);
  });

  it('tell the objects of the client that hold a property from the value of the property', () => {
    class Paging {
      @Expose({ path: ['page', 'size'] })
      @IsInt()
      pageSize!: number;
    }
    const names = plainNames('input').of(Paging);

    expect([names.leadsInside(['page']), names.leadsInside(['page', 'size'])]).toEqual([true, false]);
    expect(names.propertyAt(['page', 'size'])).toBe('pageSize');
  });

  it('leave out of the validation a missing property that a condition may have left out, only of what goes out', () => {
    class Account {
      @Exclude({ if: () => true })
      @IsString()
      mail!: string;
    }
    const validates = (direction: 'input' | 'output', account: object): boolean =>
      (plainNames(direction).validation.properties as (property: string, cls: AnyClass, object: object) => boolean)(
        'mail',
        Account,
        account,
      );

    expect(validates('output', new Account())).toBe(false);
    expect(validates('output', Object.assign(new Account(), { mail: 5 }))).toBe(true);
    // The client sends no condition: a value that lacks is missing.
    expect(validates('input', new Account())).toBe(true);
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
    const validates = (property: string, options?: ClassTransformOptions): boolean =>
      (
        plainNames('output', options).validation.properties as (
          property: string,
          cls: AnyClass,
          object: object,
        ) => boolean
      )(property, Post, new Post());

    expect(validates('title', { exposeNullFields: false })).toBe(false);
    expect(validates('tags', { exposeNullFields: false })).toBe(true);
    // By default a null goes out: a title that lacks is missing.
    expect(validates('title')).toBe(true);
  });
});

describe('the error of a discriminator', () => {
  it('shows no value for a name that the object only inherits', () => {
    const error = new DiscriminatorError(['circle'], { path: ['constructor'] });

    expect(errorOfTransformation(error, {})).not.toHaveProperty('value');
    expect(errorOfTransformation(error, { constructor: 'blob' })).toMatchObject({ value: 'blob' });
  });
});
