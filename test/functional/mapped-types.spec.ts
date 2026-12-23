import { Exclude, Expose, Transform, Type } from '@kken94/class-transformer';
import { IsEmail, IsInt, IsString, Length, Min, ValidateNested } from '@kken94/class-validator';
import { IntersectionType, OmitType, PartialType, PickType } from '@kken94/class-validator/mapped-types';
import { Body, Get, JsonController, Patch, Post, QueryParams } from '../../src';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { documentOf } from '../utilities/openapi';
import { problem } from '../utilities/problems';
import { jsonRequest } from '../utilities/requests';

// The classes that the mapped types of @kken94/class-validator make, used as parameter and result types: they carry
// the rules of class-validator, the decorators of class-transformer and the declared types of the properties that
// they take, which the server reads through the two packages as they are published.

class AddressDto {
  @IsString()
  city!: string;
}

class CreateUserDto {
  @IsString()
  @Length(1, 50)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  name!: string;

  @IsEmail()
  @Expose({ name: 'email_address' })
  email!: string;

  @ValidateNested()
  @Type(() => AddressDto)
  address!: AddressDto;

  @IsString()
  @Exclude({ toPlainOnly: true })
  password!: string;

  @IsInt()
  role = 1;
}

class AuditDto {
  @IsString()
  @Length(3, 3)
  source!: string;
}

class QueryDto {
  @IsInt()
  @Min(1)
  page!: number;

  @IsString()
  sort!: string;
}

class UpdateUserDto extends PartialType(CreateUserDto) {}
class PublicUserDto extends OmitType(CreateUserDto, ['password']) {}
class CredentialsDto extends PickType(CreateUserDto, ['name', 'password']) {}
class ListQuery extends PickType(QueryDto, ['page']) {}
class AuditedUserDto extends IntersectionType(CreateUserDto, AuditDto) {}

@JsonController('/users')
class UserController {
  @Patch('/')
  update(@Body() user: UpdateUserDto): unknown {
    return { user, isInstance: user instanceof UpdateUserDto, isAddress: user.address instanceof AddressDto };
  }

  @Post('/public')
  createPublic(@Body() user: PublicUserDto): unknown {
    return { name: user.name };
  }

  @Post('/audited')
  createAudited(@Body() user: AuditedUserDto): unknown {
    return { name: user.name, source: user.source };
  }

  @Get('/credentials')
  credentials(): CredentialsDto {
    return Object.assign(new CredentialsDto(), { name: 'Ann', password: 'secret' });
  }

  @Get('/')
  list(@QueryParams() query: ListQuery): unknown {
    return { page: query.page, type: typeof query.page };
  }
}

const options = {
  controllers: [UserController],
  validation: { whitelist: true, forbidNonWhitelisted: true },
};

describe.each(drivers)('the classes of the mapped types on %s', (_driver, create) => {
  const server = serve(() => create(options));

  async function send(method: string, path: string, body: unknown): Promise<{ status: number; body: any }> {
    const response = await fetch(`${server.url}/users${path}`, { ...jsonRequest(body), method });
    return { status: response.status, body: await response.json() };
  }

  it('make every property of PartialType optional, and keep the initial values', async () => {
    expect(await send('PATCH', '/', {})).toEqual({
      status: 200,
      body: { user: { role: 1 }, isInstance: true, isAddress: false },
    });
  });

  it('keep the rules of the properties that they take', async () => {
    const response = await send('PATCH', '/', { name: 5 });

    expect(response.status).toBe(400);
    expect(response.body.detail).toBe('Request body is invalid: name (isString, isLength)');
  });

  it('build the nested instances that the copied @Type() names, and validate them', async () => {
    const response = await send('PATCH', '/', { address: { city: 1 } });

    expect(response.status).toBe(400);
    expect(response.body.detail).toBe('Request body is invalid: address.city (isString)');
    expect((await send('PATCH', '/', { address: { city: 'Rome' } })).body).toEqual({
      user: { address: { city: 'Rome' }, role: 1 },
      isInstance: true,
      isAddress: true,
    });
  });

  it('keep the names and the transformations of class-transformer', async () => {
    expect((await send('PATCH', '/', { email_address: 'ann@example.com', name: '  Ann ' })).body.user).toEqual({
      email_address: 'ann@example.com',
      name: 'Ann',
      role: 1,
    });
  });

  it('leave out the properties of OmitType, which the whitelist then refuses', async () => {
    const user = { name: 'Ann', email_address: 'ann@example.com', address: { city: 'Rome' } };

    expect(await send('POST', '/public', user)).toEqual({ status: 200, body: { name: 'Ann' } });
    expect(await send('POST', '/public', { ...user, password: 'secret' })).toEqual({
      status: 400,
      body: problem(400, 'ParamValidationError', 'Request body is invalid: password (whitelistValidation)', {
        errors: [
          {
            property: 'password',
            value: 'secret',
            constraints: { whitelistValidation: 'property password should not exist' },
          },
        ],
      }),
    });
  });

  it('validate the rules of every class of IntersectionType', async () => {
    const user = {
      name: 'Ann',
      email_address: 'ann@example.com',
      address: { city: 'Rome' },
      password: 'secret',
      source: 'web',
    };

    expect(await send('POST', '/audited', user)).toEqual({ status: 200, body: { name: 'Ann', source: 'web' } });
    expect((await send('POST', '/audited', { ...user, source: 'mobile' })).body.detail).toBe(
      'Request body is invalid: source (isLength)',
    );
    expect((await send('POST', '/audited', { ...user, email_address: 'ann' })).body.detail).toBe(
      'Request body is invalid: email_address (isEmail)',
    );
  });

  it('send a result of PickType without what @Exclude() hides', async () => {
    const response = await fetch(`${server.url}/users/credentials`);

    expect(await response.json()).toEqual({ name: 'Ann' });
  });

  it('convert the strings of the query to the declared types that PickType copies', async () => {
    expect(await (await fetch(`${server.url}/users?page=2`)).json()).toEqual({ page: 2, type: 'number' });
    expect((await fetch(`${server.url}/users?page=0`)).status).toBe(400);
    expect((await fetch(`${server.url}/users?page=2&sort=name`)).status).toBe(400);
  });
});

describe('the OpenAPI document of the classes of the mapped types', () => {
  it('describes their properties, their names and their references', async () => {
    const document = await documentOf(options);
    const schemas = document.components?.schemas ?? {};

    // PartialType makes each property optional with @IsOptional(), which lets null through too. The class gives the role
    // a default, which a body without one gets.
    expect(schemas.UpdateUserDto).toEqual({
      type: 'object',
      properties: {
        name: { type: ['string', 'null'], minLength: 1, maxLength: 50 },
        email_address: { type: ['string', 'null'], format: 'email' },
        address: { anyOf: [{ $ref: '#/components/schemas/AddressDto' }, { type: 'null' }] },
        password: { type: ['string', 'null'] },
        role: { type: ['integer', 'null'], default: 1 },
      },
    });
    expect(schemas.PublicUserDto?.properties).not.toHaveProperty('password');
    expect(schemas.PublicUserDto?.required).toEqual(['name', 'email_address', 'address']);
    expect(schemas.AddressDto).toEqual({
      type: 'object',
      properties: { city: { type: 'string' } },
      required: ['city'],
    });
  });
});
