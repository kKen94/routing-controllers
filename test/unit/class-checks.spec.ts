import {
  Discriminator,
  Exclude,
  Expose,
  instanceToPlain,
  plainToInstance,
  snakeCaseNaming,
  Type,
} from '@kken94/class-transformer';
import { AnyOf, IsInstance, IsInt, IsNumber, IsString, ValidateNested, ValidateObject } from '@kken94/class-validator';
import {
  Body,
  Get,
  JsonController,
  ParamConfigurationError,
  Post,
  type AnyClass,
  type BodyOptions,
  type RoutingControllersOptions,
} from '../../src';
import { createKoaServer } from '../../src/koa';
import { ResponseSchema } from '../../src/openapi';
import { thrownBy } from '../utilities/openapi';

// The startup check of the classes that the values of a server are validated against: it walks to every class that
// class-transformer can build for them, and names the property or the discriminator that leads to a wrong one.

/**
 * The problems of a class as the body of an action.
 */
function problemsOf(type: AnyClass, options: RoutingControllersOptions = {}, body: BodyOptions = {}): string[] {
  @JsonController()
  class BodyController {
    @Post('/')
    add(@Body({ type, ...body }) value: unknown): unknown {
      return value;
    }
  }
  try {
    createKoaServer({ controllers: [BodyController], ...options });
    return [];
  } catch (error) {
    if (error instanceof ParamConfigurationError) return error.problems.map(({ message }) => message);
    throw error;
  }
}

/**
 * The problems of a class as the response of an action, with the responseValidation option.
 */
function responseProblemsOf(type: AnyClass, options: RoutingControllersOptions = {}): string[] {
  @JsonController()
  class ResponseController {
    @Get('/')
    @ResponseSchema(type)
    get(): unknown {
      return undefined;
    }
  }
  const create = (): unknown =>
    createKoaServer({ controllers: [ResponseController], responseValidation: true, ...options });
  try {
    create();
    return [];
  } catch (error) {
    const [title, ...lines] = (error as Error).message.split('\n');
    if (title !== 'The responseValidation option would refuse every response of these actions:') throw error;
    return lines.map(line => line.replace(`- ResponseController.get, @ResponseSchema(${type.name}): `, ''));
  }
}

const noRules = (cls: string, role: string): string =>
  `${cls}, ${role}, has no validation rules, so with forbidUnknownValues every request with a value for it would get a ` +
  `400 (unknownValue): add rules to ${cls}, or set \`validation: { forbidUnknownValues: false }\`.`;

describe('the startup check of the classes', () => {
  @Discriminator({
    property: 'kind',
    subTypes: () => [
      { name: 'circle', value: Circle },
      { name: 'line', value: Line },
      { name: 'drawing', value: Drawing },
    ],
    fallback: () => UnknownShape,
  })
  abstract class Shape {}
  class Circle extends Shape {
    @IsNumber()
    radius!: number;
  }
  class Line extends Shape {}
  class UnknownShape extends Shape {}
  // A drawing holds shapes, drawings included.
  class Drawing extends Shape {
    @ValidateNested({ each: true })
    @Type(() => Shape)
    shapes!: Shape[];
  }

  it('checks the subclasses and the fallback of a discriminator in place of the class, which needs no rules', () => {
    expect(problemsOf(Shape)).toEqual([
      noRules('Line', 'a subtype of Shape'),
      noRules('UnknownShape', 'a subtype of Shape'),
    ]);
    expect(problemsOf(Shape, {}, { isArray: true })).toHaveLength(2);
    expect(problemsOf(Shape, { validation: { forbidUnknownValues: false } })).toEqual([]);
    expect(problemsOf(Circle)).toEqual([]);
  });

  it('checks the class itself when its discriminator names it', () => {
    @Discriminator({
      property: 'kind',
      subTypes: () => [
        { name: 'photo', value: Photo },
        { name: 'portrait', value: Portrait },
      ],
    })
    class Photo {}
    class Portrait extends Photo {
      @IsString()
      person!: string;
    }

    expect(problemsOf(Photo)).toEqual([
      'Photo has no validation rules, so with forbidUnknownValues every request would get a 400 (unknownValue): add ' +
        'rules to Photo, set `validate: false` on the parameter, or set `validation: { forbidUnknownValues: false }`.',
    ]);
  });

  it('names the property that leads to a subclass, and those of its own discriminator', () => {
    class Page {
      @ValidateNested()
      @Type(() => Shape)
      shape!: Shape;
    }
    class Plain {}
    class Book {
      @ValidateNested()
      @Type(() => Object, { discriminator: { property: 'kind', subTypes: () => [{ name: 'plain', value: Plain }] } })
      cover!: object;

      @ValidateNested()
      @Type(() => Object, {
        discriminator: { property: 'kind', subTypes: [{ name: 'circle', value: Circle }], fallback: () => Line },
      })
      back!: object;
    }

    expect(problemsOf(Page)).toEqual([
      noRules('Line', 'a subtype of Shape, the class of Page.shape'),
      noRules('UnknownShape', 'a subtype of Shape, the class of Page.shape'),
    ]);
    expect(problemsOf(Book)).toEqual([
      noRules('Plain', 'the class of Book.cover'),
      noRules('Line', 'a class of Book.back'),
    ]);
  });

  it('goes through the classes of a union', () => {
    class Paper {}
    class Post {
      @AnyOf([
        [IsInstance(Circle), ValidateNested()],
        [IsInstance(Paper), ValidateNested()],
      ])
      content!: Circle | Paper;

      @AnyOf([ValidateNested(), IsNumber()], { each: true })
      @Type(() => Paper)
      papers!: (Paper | number)[];

      @AnyOf([IsString(), ValidateNested()])
      text!: unknown;
    }

    expect(problemsOf(Post)).toEqual([
      noRules('Paper', 'a class of Post.content'),
      'Post.text has @ValidateNested() but no class for its value, which would stay a plain object and fail or skip ' +
        'its validation: add @Type(() => TheClass) to Post.text.',
    ]);
    // Both are about the validation.
    expect(problemsOf(Post, {}, { validate: false })).toEqual([]);
  });

  it('counts the rules about the whole object as rules', () => {
    @ValidateObject({ validate: () => true })
    class Checked {}

    expect(problemsOf(Checked)).toEqual([]);
  });

  it('reports a discriminator without a class for the values', () => {
    // Its list names no class of the hierarchy of Triangle.
    class Triangle extends Shape {
      @IsNumber()
      side!: number;
    }
    class Holder {
      @ValidateNested()
      @Type(() => Object, { discriminator: { property: 'kind', subTypes: [] } })
      held!: object;

      @ValidateNested()
      @Type(() => Triangle)
      triangle!: Triangle;
    }

    expect(problemsOf(Holder)).toEqual([
      'Holder.held: the discriminator "kind" has no subtypes: add the classes of its values to its subTypes.',
      'Triangle, the class of Holder.triangle: the discriminator "kind" has no subtype for this class: add Triangle ' +
        'to its subTypes.',
    ]);
  });

  it('asks for the classes of the values of a property in a class that is itself a subtype', () => {
    @Discriminator({ property: 'kind', subTypes: () => [{ name: 'holding', value: Holding }] })
    abstract class Base {}
    class Holding extends Base {
      @ValidateNested()
      @Type(() => Object, { discriminator: { property: 'type', subTypes: [] } })
      held!: object;
    }

    expect(problemsOf(Base)).toEqual([
      expect.stringMatching(
        /Holding.held: the discriminator "type" has no subtypes: add the classes of its values to its subTypes\.$/,
      ),
    ]);
  });

  it('asks for the classes of the values when the class with the discriminator names none', () => {
    @Discriminator({ property: 'kind', subTypes: () => [] })
    abstract class Empty {}
    class Extending extends Empty {
      @IsNumber()
      side!: number;
    }

    expect(problemsOf(Empty)).toEqual([
      'Empty: the discriminator "kind" has no subtypes: add the classes of its values to its subTypes.',
    ]);
    expect(problemsOf(Extending)).toEqual([
      'Extending: the discriminator "kind" has no subtype for this class: add Extending to its subTypes.',
    ]);
  });

  describe('gives the text of class-transformer for the declarations that it refuses for each value', () => {
    @Discriminator({ property: 'kind', subTypes: () => [{ name: 'a', value: undefined as unknown as typeof Circle }] })
    class Shelf {}
    class Room {
      @ValidateNested()
      @Type(() => Shelf)
      shelf!: Shelf;
    }

    it('such as a subtype without a class', () => {
      const { message } = thrownBy(() => plainToInstance(Shelf, { kind: 'a' }));

      expect(problemsOf(Shelf)).toEqual([`Shelf: ${message}`]);
      expect(problemsOf(Room)).toEqual([`Shelf, the class of Room.shelf: ${message}`]);
    });

    it('on a parameter that is not validated too, for which the rules do not matter', () => {
      expect(problemsOf(Shelf, {}, { validate: false })).toHaveLength(1);
      expect(problemsOf(Room, { validation: false })).toHaveLength(1);
      expect(problemsOf(Shape, {}, { validate: false })).toEqual([]);
    });

    it('such as two properties that a naming policy gives one name, whether or not they have @Expose()', () => {
      class Exposed {
        @Expose()
        @IsInt()
        pageSize!: number;

        @Expose({ name: 'page_size' })
        @IsInt()
        otherSize!: number;
      }
      class Ruled {
        @IsInt()
        userId!: number;

        @IsInt()
        userID!: number;
      }
      const options = { namingPolicy: snakeCaseNaming };

      for (const [cls, plain] of [
        [Exposed, { page_size: 1 }],
        [Ruled, { user_id: 1 }],
      ] as const) {
        const { message } = thrownBy(() => plainToInstance<object, object>(cls, plain, options));
        expect(problemsOf(cls)).toEqual([]);
        expect(problemsOf(cls, { plainToInstanceOptions: options })).toEqual([`${cls.name}: ${message}`]);
        // The parameter has options of its own.
        expect(problemsOf(cls, { plainToInstanceOptions: options }, { transform: {} })).toEqual([]);
        expect(problemsOf(cls, {}, { transform: options })).toHaveLength(1);
      }
    });
  });

  describe('for the classes that the results are validated against', () => {
    it('walks to the same classes', () => {
      expect(responseProblemsOf(Shape)).toEqual([
        'Line, a subtype of Shape, has no validation rules, so with forbidUnknownValues every response with a value ' +
          'for it would fail its validation and get a 500 (unknownValue): add rules to Line, or set ' +
          '`responseValidation: { forbidUnknownValues: false }`.',
        expect.stringContaining('UnknownShape, a subtype of Shape, has no validation rules'),
      ]);
    });

    it('reads the names that go out, with the options of the results', () => {
      class Account {
        @IsInt()
        userId!: number;

        @Exclude({ toPlainOnly: true })
        @IsInt()
        userID!: number;
      }
      class Members {
        @IsInt()
        userId!: number;

        @IsInt()
        userID!: number;
      }
      const options = { namingPolicy: snakeCaseNaming };
      const members = Object.assign(new Members(), { userId: 1, userID: 2 });
      const { message } = thrownBy(() => instanceToPlain(members, options));

      expect(responseProblemsOf(Members, { instanceToPlainOptions: options })).toEqual([`Members: ${message}`]);
      expect(responseProblemsOf(Members, { plainToInstanceOptions: options })).toEqual([]);
      expect(responseProblemsOf(Members, { instanceToPlainOptions: options, classTransformer: false })).toEqual([]);
      // One of the two never goes out.
      expect(responseProblemsOf(Account, { instanceToPlainOptions: options })).toEqual([]);
    });
  });
});
