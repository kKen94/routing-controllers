import { Exclude, Expose, instanceToPlain, plainToInstance } from '@kken94/class-transformer';
import { PartialType, PickType } from '@kken94/class-validator/mapped-types';
import { Body, JsonController, Post } from '../../src';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';

// The mapped types of @kken94/class-validator copy the decorators of @kken94/class-transformer onto the classes they
// make, which the server then reads to build the bodies and to send the results: a mapped class must convert as
// class-transformer converts the class it comes from. EmployeeDto excludes its properties by default because
// EntityDto, two classes up, has @Exclude(), and some of its properties have several @Expose() and @Exclude(), each
// for one direction, in one class or across the hierarchy: EntityDto excludes token from plain objects, and
// EmployeeDto from instances, so that EmployeeDto excludes it in both directions.

@Exclude()
class EntityDto {
  @Expose()
  id!: number;

  @Expose({ name: 'created_at', toPlainOnly: true })
  createdAt!: string;

  internal!: string;

  @Expose()
  @Exclude({ toPlainOnly: true })
  token!: string;
}

class PersonDto extends EntityDto {
  @Expose({ name: 'full_name', toClassOnly: true })
  name!: string;

  @Expose({ toClassOnly: true })
  @Exclude({ toPlainOnly: true })
  password!: string;

  nickname!: string;
}

class EmployeeDto extends PersonDto {
  @Expose({ name: 'full_name', toPlainOnly: true })
  declare name: string;

  @Exclude({ toClassOnly: true })
  declare createdAt: string;

  @Expose()
  badge!: string;

  @Exclude({ toClassOnly: true })
  declare token: string;
}

const PICKED = ['name', 'password', 'nickname', 'createdAt', 'token'] as const;

class EmployeePatch extends PartialType(EmployeeDto) {}
class EmployeeCredentials extends PickType(EmployeeDto, PICKED) {}

/** A body with a key for each name that a property of EmployeeDto has in one direction or the other. */
const body = {
  id: 7,
  full_name: 'Ada Lovelace',
  name: 'Ada',
  created_at: '2026-01-01',
  createdAt: '2026-01-02',
  internal: 'audit',
  password: 'secret',
  nickname: 'Countess',
  badge: 'B-1',
  token: 'T-1',
};

/** The values of the properties of an employee, as the class holds them. */
const values = {
  id: 7,
  createdAt: '2026-01-02',
  internal: 'audit',
  name: 'Ada Lovelace',
  password: 'secret',
  nickname: 'Countess',
  badge: 'B-1',
  token: 'T-1',
};

/** The properties that PickType takes, from an object of EmployeeDto, in a new EmployeeDto. */
function picked(employee: EmployeeDto): EmployeeDto {
  const employeePicked = new EmployeeDto();
  for (const property of PICKED) employeePicked[property] = employee[property];
  return employeePicked;
}

/** A value as JSON sends it, without the properties whose value is undefined. */
function asJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

describe('the classes of the mapped types, with the decorators of class-transformer', () => {
  it('are built from a plain object as class-transformer builds the class they come from', () => {
    const source = plainToInstance(EmployeeDto, body);

    // EmployeeDto reads only what it exposes to a class, under the name of that direction.
    expect({ ...source }).toEqual({ id: 7, name: 'Ada Lovelace', password: 'secret', badge: 'B-1' });
    expect({ ...plainToInstance(EmployeePatch, body) }).toEqual({ ...source });
    expect({ ...plainToInstance(EmployeeCredentials, body) }).toEqual({ ...picked(source) });
  });

  it('give a plain object as class-transformer gives it for the class they come from', () => {
    const employee = Object.assign(new EmployeeDto(), values);

    // EmployeeDto sends only what it exposes to a plain object, under the name of that direction.
    expect(instanceToPlain(employee)).toEqual({
      id: 7,
      created_at: '2026-01-02',
      full_name: 'Ada Lovelace',
      badge: 'B-1',
    });
    expect(instanceToPlain(Object.assign(new EmployeePatch(), values))).toEqual(instanceToPlain(employee));
    expect(instanceToPlain(Object.assign(new EmployeeCredentials(), picked(employee)))).toEqual(
      instanceToPlain(picked(employee)),
    );
  });
});

@JsonController('/employees')
class EmployeeController {
  @Post('/patch')
  patch(@Body() employee: EmployeePatch): EmployeePatch {
    return employee;
  }

  @Post('/credentials')
  credentials(@Body() employee: EmployeeCredentials): EmployeeCredentials {
    return employee;
  }
}

describe.each(drivers)('the classes of the mapped types, as bodies and results on %s', (_driver, create) => {
  // The classes have no rules of class-validator: the requests are only converted.
  const server = serve(() => create({ controllers: [EmployeeController], validation: false }));

  async function send(path: string): Promise<{ status: number; body: unknown }> {
    const response = await fetch(`${server.url}/employees${path}`, { ...jsonRequest(body), method: 'POST' });
    return { status: response.status, body: await response.json() };
  }

  it('convert as class-transformer converts the class they come from', async () => {
    const source = plainToInstance(EmployeeDto, body);

    expect(await send('/patch')).toEqual({ status: 200, body: asJson(instanceToPlain(source)) });
    expect(asJson(instanceToPlain(source))).toEqual({ id: 7, full_name: 'Ada Lovelace', badge: 'B-1' });
    expect(await send('/credentials')).toEqual({ status: 200, body: asJson(instanceToPlain(picked(source))) });
    expect(asJson(instanceToPlain(picked(source)))).toEqual({ full_name: 'Ada Lovelace' });
  });
});
