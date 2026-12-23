import { Discriminator, Exclude, Expose, Type } from '@kken94/class-transformer';
import { IsEmail, IsInt, IsString, ValidateNested } from '@kken94/class-validator';
import { Body, Get, getMetadataArgsStorage, JsonController, Post, QueryParam } from '../../src';
import { OpenAPI, ResponseSchema, routingControllersToSpec } from '../../src/openapi';
import { classSchemasOf, documentOf, operationsById, requestBodyOf, responseOf } from '../utilities/openapi';

describe('component schemas', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  it('describes the classes that the routes use, the classes they reference and those of schemas.classes', async () => {
    class TagDto {
      @IsString()
      label: string;
    }
    class PostDto {
      @IsString()
      title: string;

      @ValidateNested({ each: true })
      @Type(() => TagDto)
      tags: TagDto[];
    }
    class FilterDto {
      @IsString()
      text: string;
    }
    class UnusedDto {
      @IsString()
      unused: string;
    }
    class ClientDto {
      @IsInt()
      version: number;
    }
    @JsonController('/posts')
    class PostsController {
      @Post('/')
      create(@Body() post: PostDto, @QueryParam('filter') filter: FilterDto) {
        return [post, filter];
      }
    }

    const document = await documentOf({ controllers: [PostsController] }, { schemas: { classes: [ClientDto] } });

    expect(classSchemasOf(document)).toEqual({
      ClientDto: { type: 'object', properties: { version: { type: 'integer' } }, required: ['version'] },
      FilterDto: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
      PostDto: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          tags: { type: 'array', items: { $ref: '#/components/schemas/TagDto' } },
        },
        required: ['title', 'tags'],
      },
      TagDto: { type: 'object', properties: { label: { type: 'string' } }, required: ['label'] },
    });
    expect(Object.keys(document.components?.schemas ?? {})).not.toContain(UnusedDto.name);
  });

  it('follows the names of @Expose() and a class-level @Exclude(), as class-transformer stores them', async () => {
    @Exclude()
    class AccountDto {
      @Expose()
      @IsInt()
      id: number;

      @Expose({ name: 'mail' })
      @IsEmail()
      email: string;

      @IsString()
      passwordHash: string;
    }
    class ContactDto {
      @Expose({ name: 'email_address' })
      @IsEmail()
      email: string;
    }
    @JsonController('/accounts')
    class AccountsController {
      @Post('/')
      @ResponseSchema(AccountDto)
      create(@Body() account: AccountDto, @QueryParam('contact') contact: ContactDto) {
        return [account, contact];
      }
    }

    const document = await documentOf({ controllers: [AccountsController] });

    expect(classSchemasOf(document)).toEqual({
      AccountDto: {
        type: 'object',
        properties: { id: { type: 'integer' }, mail: { type: 'string', format: 'email' } },
        required: ['id', 'mail'],
      },
      ContactDto: {
        type: 'object',
        properties: { email_address: { type: 'string', format: 'email' } },
        required: ['email_address'],
      },
    });
  });

  it('names the response schema of a class with the Output suffix when it differs from its request schema', async () => {
    class AccountDto {
      @IsEmail()
      email: string;

      @IsString()
      @Exclude({ toPlainOnly: true })
      password: string;
    }
    class ProfileDto {
      @IsString()
      name: string;
    }
    @JsonController('/accounts')
    class AccountsController {
      @Post('/')
      @ResponseSchema(AccountDto, { statusCode: 201 })
      create(@Body() account: AccountDto, @QueryParam('profile') profile: ProfileDto) {
        return [account, profile];
      }

      @Get('/profile')
      @ResponseSchema(ProfileDto)
      profile() {
        return;
      }
    }

    const document = await documentOf({ controllers: [AccountsController] });
    const operations = operationsById(document);

    expect(classSchemasOf(document)).toEqual({
      AccountDto: {
        type: 'object',
        properties: { email: { type: 'string', format: 'email' }, password: { type: 'string' } },
        required: ['email', 'password'],
      },
      AccountDtoOutput: {
        type: 'object',
        properties: { email: { type: 'string', format: 'email' } },
        required: ['email'],
      },
      // The same schema both ways keeps one name.
      ProfileDto: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    });
    expect(requestBodyOf(operations['AccountsController.create']).content['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/AccountDto',
    });
    expect(responseOf(operations['AccountsController.create'], '201').content?.['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/AccountDtoOutput',
    });
    expect(responseOf(operations['AccountsController.profile'], '200').content?.['application/json']?.schema).toEqual({
      $ref: '#/components/schemas/ProfileDto',
    });
  });

  it('gives the Output suffix to the classes that reference a class with an Output schema', async () => {
    class SecretDto {
      @IsString()
      @Exclude({ toPlainOnly: true })
      secret: string;

      @IsString()
      hint: string;
    }
    class OwnerDto {
      @ValidateNested()
      @Type(() => SecretDto)
      secret: SecretDto;
    }
    @JsonController('/owners')
    class OwnersController {
      @Post('/')
      @ResponseSchema(OwnerDto)
      create(@Body() owner: OwnerDto) {
        return owner;
      }
    }

    const document = await documentOf({ controllers: [OwnersController] });

    expect(Object.keys(classSchemasOf(document))).toEqual([
      'OwnerDto',
      'OwnerDtoOutput',
      'SecretDto',
      'SecretDtoOutput',
    ]);
    expect(document.components?.schemas?.OwnerDto).toMatchObject({
      properties: { secret: { $ref: '#/components/schemas/SecretDto' } },
    });
    expect(document.components?.schemas?.OwnerDtoOutput).toMatchObject({
      properties: { secret: { $ref: '#/components/schemas/SecretDtoOutput' } },
    });
  });

  it('describes a class with a discriminator as one of the classes that it names, which every response tells', async () => {
    @Discriminator({
      property: 'kind',
      subTypes: () => [
        { name: 'circle', value: CircleDto },
        { name: 'square', value: SquareDto },
      ],
    })
    abstract class ShapeDto {}
    class CircleDto extends ShapeDto {
      @IsInt()
      radius: number;
    }
    class SquareDto extends ShapeDto {
      @IsInt()
      side: number;
    }
    @JsonController('/shapes')
    class ShapesController {
      @Post('/')
      @ResponseSchema(ShapeDto)
      create(@Body() shape: ShapeDto) {
        return shape;
      }
    }

    const document = await documentOf({ controllers: [ShapesController] });
    const one = (circle: string, square: string): object => ({
      oneOf: [
        {
          $ref: `#/components/schemas/${circle}`,
          properties: { kind: { const: 'circle' } },
          required: ['kind'],
        },
        {
          $ref: `#/components/schemas/${square}`,
          properties: { kind: { const: 'square' } },
          required: ['kind'],
        },
      ],
      discriminator: {
        propertyName: 'kind',
        mapping: { circle: `#/components/schemas/${circle}`, square: `#/components/schemas/${square}` },
      },
    });
    const circle = { type: 'object', properties: { radius: { type: 'integer' }, kind: { const: 'circle' } } };
    const square = { type: 'object', properties: { side: { type: 'integer' }, kind: { const: 'square' } } };

    // A request for a CircleDto itself needs no kind, and a response always has it.
    expect(classSchemasOf(document)).toEqual({
      ShapeDto: one('CircleDto', 'SquareDto'),
      ShapeDtoOutput: one('CircleDtoOutput', 'SquareDtoOutput'),
      CircleDto: { ...circle, required: ['radius'] },
      CircleDtoOutput: { ...circle, required: ['radius', 'kind'] },
      SquareDto: { ...square, required: ['side'] },
      SquareDtoOutput: { ...square, required: ['side', 'kind'] },
    });
  });

  it('rejects a response schema whose Output name another class has', () => {
    class AccountDto {
      @IsString()
      @Exclude({ toPlainOnly: true })
      password: string;
    }
    class AccountDtoOutput {
      @IsString()
      email: string;
    }
    @JsonController('/accounts')
    class AccountsController {
      @Post('/')
      @ResponseSchema(AccountDto)
      create(@Body() account: AccountDto, @QueryParam('other') other: AccountDtoOutput) {
        return [account, other];
      }
    }

    expect(() => routingControllersToSpec({ controllers: [AccountsController] })).toThrow(
      new TypeError(
        'The response schema of AccountDto differs from its request schema, and would be named AccountDtoOutput, ' +
          'which another schema already has: rename one of the classes.',
      ),
    );
  });

  it('rejects two classes of one name', () => {
    const first = (() => {
      class ItemDto {
        @IsString()
        name: string;
      }
      return ItemDto;
    })();
    const second = (() => {
      class ItemDto {
        @IsInt()
        count: number;
      }
      return ItemDto;
    })();
    @JsonController('/items')
    class ItemsController {
      @Post('/')
      @ResponseSchema(second)
      create(@Body({ type: first }) item: unknown) {
        return item;
      }
    }

    expect(() => routingControllersToSpec({ controllers: [ItemsController] })).toThrow(
      new TypeError(
        'Two classes are named ItemDto, and the name of a schema must be unique: rename one of them, or give it a ' +
          'static property with another name and pass that property as the schemas.schemaNameField option.',
      ),
    );
  });

  it('reads class-transformer metadata unless the schemas option or the server turns it off', async () => {
    class LineDto {
      @IsString()
      text: string;
    }
    class OrderDto {
      @ValidateNested({ each: true })
      @Type(() => LineDto)
      lines: LineDto[];
    }
    @JsonController('/orders')
    class OrdersController {
      @Post('/')
      create(@Body() order: OrderDto) {
        return order;
      }
    }
    const linesOf = async (...args: Parameters<typeof routingControllersToSpec>) =>
      (await documentOf(...args)).components?.schemas?.OrderDto?.properties;

    expect(await linesOf({ controllers: [OrdersController] })).toEqual({
      lines: { type: 'array', items: { $ref: '#/components/schemas/LineDto' } },
    });
    // Without the metadata of @Type(), the class of the items is unknown.
    const unknownItems = { lines: { type: 'array', items: { type: 'object' } } };
    expect(
      await linesOf({ controllers: [OrdersController] }, { schemas: { classTransformerMetadataStorage: null } }),
    ).toEqual(unknownItems);
    expect(await linesOf({ controllers: [OrdersController], classTransformer: false })).toEqual(unknownItems);
  });

  it('passes the other options of the schemas option to @kken94/class-validator/json-schema', async () => {
    class ContactDto {
      static schemaName = 'Contact';

      @IsEmail()
      email: string;
    }
    class NoteDto {
      @IsString()
      text: string;
    }
    class TagDto {
      // An empty name names nothing: the class name applies.
      static schemaName = '';

      @IsString()
      label: string;
    }
    @JsonController('/contacts')
    class ContactsController {
      @Post('/')
      @ResponseSchema(ContactDto)
      create(@Body() contact: ContactDto, @QueryParam('note') note: NoteDto, @QueryParam('tag') tag: TagDto) {
        return [contact, note, tag];
      }
    }

    const document = await documentOf(
      { controllers: [ContactsController] },
      {
        schemas: {
          schemaNameField: 'schemaName',
          additionalConverters: { isEmail: { type: 'string', format: 'email', description: 'An address' } },
        },
      },
    );

    expect(classSchemasOf(document)).toEqual({
      Contact: {
        type: 'object',
        properties: { email: { type: 'string', format: 'email', description: 'An address' } },
        required: ['email'],
      },
      NoteDto: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
      TagDto: { type: 'object', properties: { label: { type: 'string' } }, required: ['label'] },
    });
    expect(requestBodyOf(operationsById(document)['ContactsController.create']).content['application/json']).toEqual({
      schema: { $ref: '#/components/schemas/Contact' },
    });
  });

  it('describes built-in response types inline', async () => {
    @JsonController('/built-ins')
    class BuiltInsController {
      @Get('/')
      @ResponseSchema(Number, { statusCode: 200 })
      @ResponseSchema(Boolean, { statusCode: 201 })
      @ResponseSchema(Date, { statusCode: 202 })
      @ResponseSchema(Array, { statusCode: 203 })
      @ResponseSchema(Object, { statusCode: 205 })
      @ResponseSchema(Buffer, { statusCode: 206, contentType: 'application/octet-stream' })
      @ResponseSchema(String, { statusCode: 207, isArray: true })
      builtIns() {
        return;
      }
    }

    const operations = operationsById(await documentOf({ controllers: [BuiltInsController] }));
    const schemas = Object.fromEntries(
      Object.keys(operations['BuiltInsController.builtIns']?.responses ?? {}).map(status => [
        status,
        Object.values(responseOf(operations['BuiltInsController.builtIns'], status).content ?? {})[0]?.schema,
      ]),
    );

    expect(schemas).toEqual({
      '200': { type: 'number' },
      '201': { type: 'boolean' },
      '202': { type: 'string', format: 'date-time' },
      '203': { type: 'array' },
      '205': {},
      '206': {},
      '207': { type: 'array', items: { type: 'string' } },
      '4XX': { $ref: '#/components/schemas/ProblemDetails' },
      '5XX': { $ref: '#/components/schemas/ProblemDetails' },
    });
    expect(classSchemasOf(routingControllersToSpec({ controllers: [BuiltInsController] }))).toEqual({});
  });

  it('rejects references to schemas that the document does not have, and accepts those it gives', async () => {
    @JsonController('/legacy')
    class LegacyController {
      @Get('/')
      @ResponseSchema('LegacyDto')
      @OpenAPI({ responses: { '500': { $ref: '#/components/responses/ServerError' } } })
      legacy() {
        return;
      }
    }

    expect(() => routingControllersToSpec({ controllers: [LegacyController] })).toThrow(
      new TypeError(
        'The document references parts that it does not have: #/components/schemas/LegacyDto, ' +
          '#/components/responses/ServerError. The document has the schema of each class that a route uses, and of ' +
          'those of the schemas.classes option: give the others in the document option, such as in ' +
          'document.components.schemas.',
      ),
    );
    await documentOf(
      { controllers: [LegacyController] },
      {
        document: {
          components: {
            schemas: { LegacyDto: { type: 'object' } },
            responses: { ServerError: { description: 'Internal Server Error' } },
          },
        },
      },
    );
  });

  it('replaces a generated schema with the schema of the same name of the document option', async () => {
    class ItemDto {
      @IsString()
      name: string;
    }
    @JsonController('/items')
    class ItemsController {
      @Post('/')
      create(@Body() item: ItemDto) {
        return item;
      }
    }

    const document = await documentOf(
      { controllers: [ItemsController] },
      { document: { components: { schemas: { ItemDto: { type: 'object', description: 'Written by hand' } } } } },
    );

    expect(classSchemasOf(document)).toEqual({ ItemDto: { type: 'object', description: 'Written by hand' } });
  });
});
