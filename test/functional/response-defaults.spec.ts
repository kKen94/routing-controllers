import { createRequire } from 'node:module';
import { Exclude, Expose, snakeCaseNaming, Transform, Type } from '@kken94/class-transformer';
import {
  ArrayMaxSize,
  IsEmail,
  IsInt,
  IsNullable,
  IsOptional,
  IsString,
  ValidateIf,
  ValidateNested,
} from '@kken94/class-validator';
import Koa from 'koa';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import type { RoutingControllersOptions } from '../../src/index';
import { ResponseSchema } from '../../src/openapi';
import { defined } from '../utilities/defined';
import { drivers } from '../utilities/drivers';
import { listen } from '../utilities/listen';
import { documentOf, operationsById, responseOf } from '../utilities/openapi';
import { later } from '../utilities/requests';

// The responseValidation option makes an instance of the class of @ResponseSchema() to validate what goes out, and a new
// instance has the defaults of its class: none of them may stand in for a property that did not go out. The OpenAPI
// document says which ones may be missing, so each result is checked with the option and with Ajv against the document.

/** What the tests use of Ajv: the one that the validator of the documents depends on. */
interface AjvModule {
  Ajv2020: new (options: { strict: boolean; formats: Record<string, true> }) => {
    validate(schema: object, value: unknown): boolean;
  };
}

const { Ajv2020 } = createRequire(require.resolve('@seriousme/openapi-schema-validator'))(
  'ajv/dist/2020.js',
) as AjvModule;

class Status {
  @IsInt()
  id: number;

  @IsString()
  status = 'active';
}

class Contact {
  @IsInt()
  id: number;

  @IsOptional()
  @IsEmail()
  email = '';
}

class Nested {
  @ValidateNested()
  @Type(() => Status)
  child = Object.assign(new Status(), { id: 1 });

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => Contact)
  contacts = [new Contact()];
}

class Accessors {
  #status = 'active';
  #email = '';

  @IsString()
  get status(): string {
    return this.#status;
  }

  // A setter that would give the default back.
  set status(value: string | undefined) {
    this.#status = value ?? 'active';
  }

  @IsOptional()
  @IsEmail()
  get email(): string {
    return this.#email;
  }

  // A setter that cannot take undefined.
  set email(value: string) {
    this.#email = value.trim();
  }
}

class Getters {
  private readonly prefix = 'user';
  readonly #suffix = 'x';

  @IsInt()
  id: number;

  @Expose()
  @IsString()
  get label(): string {
    return [this.prefix, this.id, this.#suffix].join('-');
  }
}

class Transformed {
  @Expose()
  @Transform(({ value }) => (value as string | undefined) ?? 'active', { toClassOnly: true })
  @IsString()
  status = 'active';

  @Expose()
  @Transform(({ value }) => Number(value), { toClassOnly: true })
  @IsOptional()
  @IsInt()
  count = 0.5;
}

class Conditional {
  @IsInt()
  id: number;

  @Exclude({ toPlainOnly: true, if: ({ obj }) => obj.id === 1 })
  @IsEmail()
  email = '';

  @IsNullable()
  @IsEmail()
  mail: string | null = '';
}

class Named {
  @Expose({ name: 'user_status' })
  @IsString()
  status = 'active';

  @Expose({ path: ['address', 'zip'] })
  @IsString()
  zipCode = '00100';
}

class Policy {
  @IsString()
  firstName = 'Ada';

  // It has no rule: the whitelist refuses it when it goes out.
  internalNote = 'a note';
}

class PolicyList {
  @ValidateNested({ each: true })
  @Type(() => Policy)
  items: Policy[];
}

class Dependent {
  @Expose()
  kind = 'mail';

  @ValidateIf(({ kind }: Dependent) => kind === 'mail')
  @IsEmail()
  address = '';
}

const strict = { whitelist: true, forbidNonWhitelisted: true };

interface Row {
  cls: new () => object;
  result: unknown;
  options?: RoutingControllersOptions;
  isList?: boolean;
  isStream?: boolean;
}

const refused: Record<string, Row> = {
  'a required property': { cls: Status, result: { id: 1 } },
  'one that is null': { cls: Status, result: { id: 1, status: null } },
  'one of a nested object': { cls: Nested, result: { child: { id: 1 }, contacts: [] } },
  'a nested object': { cls: Nested, result: { contacts: [] } },
  'one of an item of a list': { cls: Status, isList: true, result: [{ id: 1, status: 'new' }, { id: 2 }] },
  'one of a later value of a stream': { cls: Status, isStream: true, result: [{ id: 1, status: 'new' }, { id: 2 }] },
  'one behind an accessor': { cls: Accessors, result: { email: 'ada@example.com' } },
  'one that a getter computes': { cls: Getters, result: { id: 1 } },
  'one that a transform fills': { cls: Transformed, result: { count: 1 } },
  'one with another name': { cls: Named, result: { address: { zip: '00100' } } },
  'one inside a path': { cls: Named, result: { user_status: 'new', address: {} } },
  'one of a class that class-transformer leaves as it is': {
    cls: Status,
    result: { id: 1 },
    options: { classTransformer: false },
  },
};

const accepted: Record<string, Row> = {
  'an optional property': { cls: Contact, result: { id: 1 } },
  'the optional ones of a nested object': {
    cls: Nested,
    result: { child: { id: 1, status: 'new' }, contacts: [{ id: 1 }] },
  },
  'an optional list': { cls: Nested, result: { child: { id: 1, status: 'new' } } },
  'an optional one of an item of a list': { cls: Contact, isList: true, result: [{ id: 1 }, { id: 2 }] },
  'an optional one of a value of a stream': { cls: Contact, isStream: true, result: [{ id: 1 }, { id: 2 }] },
  'an optional one behind an accessor': { cls: Accessors, result: { status: 'new' } },
  'none, with getters that read private fields': { cls: Getters, result: { id: 1, label: 'user-1-x' } },
  'an optional one that a transform would fill': { cls: Transformed, result: { status: 'new' } },
  'one that a condition left out': {
    cls: Conditional,
    result: Object.assign(new Conditional(), { id: 1, email: 'ada@example.com', mail: null }),
  },
  'a null that the options leave out': {
    cls: Conditional,
    result: Object.assign(new Conditional(), { id: 2, email: 'ada@example.com', mail: null }),
    options: { instanceToPlainOptions: { exposeNullFields: false } },
  },
  'one without rules, for the whitelist': {
    cls: Policy,
    result: { firstName: 'Grace' },
    options: { responseValidation: strict },
  },
  'the one that a condition of another reads': { cls: Dependent, result: {} },
};

function controllerOf({ cls, result, isList = false, isStream = false }: Row): new () => object {
  async function* values(): AsyncGenerator {
    for (const value of result as unknown[]) yield await later(value);
  }

  @JsonController('/defaults')
  class DefaultsController {
    @Get('/')
    @ResponseSchema(cls, { isArray: isList || isStream })
    get(): unknown {
      return isStream ? values() : result;
    }
  }
  return DefaultsController;
}

describe.each(drivers)('a result that lacks a property with a default in its class on %s', (_driver, create) => {
  /** The JSON that the server sends, or undefined when it answers with an error or cuts the response. */
  async function bodyOf(options: RoutingControllersOptions): Promise<unknown> {
    const app = create({ onLateError: () => undefined, ...options });
    // Koa prints the errors of the responses under way.
    if (app instanceof Koa) app.silent = true;
    const server = await listen(app);
    try {
      const response = await fetch(`${server.url}/defaults`);
      return response.ok ? await response.json().catch(() => undefined) : undefined;
    } finally {
      await server.close();
    }
  }

  /** Whether the validation accepts the result of a row, and whether the document accepts what goes out without it. */
  async function check(row: Row): Promise<{ validation: boolean; document: boolean }> {
    const options = { controllers: [controllerOf(row)], responseValidation: true, ...row.options };
    const sent = await bodyOf({ ...options, responseValidation: false });
    const validated = await bodyOf(options);
    // The validation changes nothing of what goes out.
    if (validated !== undefined) expect(validated).toEqual(sent);

    const ajv = new Ajv2020({ strict: false, formats: { email: true } });
    const document = await documentOf(options);
    const [operation] = Object.values(operationsById(document));
    const schema = responseOf(operation, '200').content?.['application/json']?.schema;
    // The references of the schema start from the root of the document.
    const described = ajv.validate({ ...defined(schema), components: document.components }, sent);
    return { validation: validated !== undefined, document: described };
  }

  it.each(Object.entries(refused))('is refused, as the document says: %s', async (_name, row) => {
    expect(await check(row)).toEqual({ validation: false, document: false });
  });

  it.each(Object.entries(accepted))('goes out, as the document says: %s', async (_name, row) => {
    expect(await check(row)).toEqual({ validation: true, document: true });
  });

  it('gives undefined to the transforms of the property', async () => {
    const received: unknown[] = [];
    class Recorded {
      @Expose()
      @Transform(({ value }) => received.push(value), { toClassOnly: true })
      @IsOptional()
      @IsString()
      status = 'active';
    }

    expect(await check({ cls: Recorded, result: {} })).toEqual({ validation: true, document: true });
    expect(received).toEqual([undefined]);
  });

  it('is still refused for a property without rules that goes out, in any item of a list', async () => {
    const items = [{ firstName: 'Ada' }, { firstName: 'Grace', internalNote: 'a note' }];
    const options = { responseValidation: strict, instanceToPlainOptions: { namingPolicy: snakeCaseNaming } };
    const listOf = (result: unknown[]): RoutingControllersOptions => ({
      controllers: [controllerOf({ cls: PolicyList, result: Object.assign(new PolicyList(), { items: result }) })],
      ...options,
    });

    expect(await bodyOf(listOf(items.slice(0, 1)))).toEqual({ items: [{ first_name: 'Ada' }] });
    expect(await bodyOf(listOf(items))).toBeUndefined();
  });

  it('is filled by the createInstance option of the results, whose defaults do not count either', async () => {
    class Built {
      @IsString()
      readonly status: string;

      constructor(source: { status: string }) {
        this.status = source.status;
      }
    }
    const createInstance = (cls: new () => object): object =>
      new (cls as unknown as typeof Built)({ status: 'active' });
    const optionsOf = (result: unknown): RoutingControllersOptions => ({
      controllers: [controllerOf({ cls: Built as unknown as new () => object, result })],
      responseValidation: true,
      instanceToPlainOptions: { createInstance },
    });

    expect(await bodyOf(optionsOf({ status: 'new' }))).toEqual({ status: 'new' });
    expect(await bodyOf(optionsOf({}))).toBeUndefined();
  });

  it('fills the collections of its class, emptied of what their constructors add', async () => {
    class Tags extends Array<string> {
      constructor() {
        super();
        this.push('default');
      }
    }
    class Names extends Set<string> {
      constructor() {
        super();
        this.add('default');
      }
    }
    class Tagged {
      @Type(() => String)
      @ArrayMaxSize(1)
      tags: Tags;

      @Type(() => String)
      @IsEmail({}, { each: true })
      names: Names;
    }
    const result = { tags: ['new'], names: ['ada@example.com'] };

    expect(await check({ cls: Tagged, result })).toEqual({ validation: true, document: true });
  });
});
