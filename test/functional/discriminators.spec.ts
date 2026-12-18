import { Type } from '@kken94/class-transformer';
import { IsBoolean, IsInt, IsString, ValidateNested } from '@kken94/class-validator';
import { Body, Get, JsonController, Post, Req } from '../../src';
import { ResponseSchema } from '../../src/openapi';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';

// A property whose class a discriminator chooses, such as `__type`, is read from the plain value, never deleted from
// it: the server builds instances from the bodies of requests and from the plain results that it validates, and
// these objects are the request's, or the application's, which keep the discriminator for every later reader
// (typestack/class-transformer#239).

abstract class Animal {
  @IsString()
  name!: string;
}

class Cat extends Animal {
  @IsBoolean()
  indoor!: boolean;
}

class Dog extends Animal {
  @IsInt()
  goodness!: number;
}

class Owner {
  @IsString()
  owner!: string;

  @ValidateNested()
  @Type(() => Animal, {
    discriminator: {
      property: '__type',
      subTypes: [
        { value: Cat, name: 'cat' },
        { value: Dog, name: 'dog' },
      ],
    },
  })
  pet!: Cat | Dog;
}

/**
 * A result that the application keeps, as a cache would: every response sends the same object.
 */
const cached = { owner: 'Ann', pet: { __type: 'dog', name: 'Rex', goodness: 10 } };

@JsonController('/pets')
class PetController {
  @Get('/instance')
  @ResponseSchema(Owner)
  instance(): Owner {
    return Object.assign(new Owner(), { owner: 'Ann', pet: Object.assign(new Cat(), { name: 'Tom', indoor: true }) });
  }

  @Get('/cached', { transformResponse: false })
  @ResponseSchema(Owner)
  cached(): unknown {
    return cached;
  }

  @Post('/plain', { transformRequest: false })
  plain(@Body() owner: Owner, @Req() request: { body: unknown }): unknown {
    return { owner, isRequestBody: owner === request.body, isInstance: owner instanceof Owner };
  }

  @Post('/instance')
  built(@Body() owner: Owner): unknown {
    return { isCat: owner.pet instanceof Cat, isDog: owner.pet instanceof Dog };
  }
}

describe.each(drivers)('discriminators on %s', (_driver, create) => {
  const server = serve(() => create({ controllers: [PetController], responseValidation: true }));

  async function json(response: Promise<Response>): Promise<{ status: number; body: unknown }> {
    const received = await response;
    return { status: received.status, body: await received.json() };
  }

  it('sends the discriminator of a result whose plain value is validated', async () => {
    const expected = { status: 200, body: { owner: 'Ann', pet: { name: 'Tom', indoor: true, __type: 'cat' } } };

    expect(await json(fetch(`${server.url}/pets/instance`))).toEqual(expected);
    expect(await json(fetch(`${server.url}/pets/instance`))).toEqual(expected);
  });

  it('keeps the discriminator of a result that the application sends as it is, for every later response', async () => {
    const expected = { status: 200, body: { owner: 'Ann', pet: { __type: 'dog', name: 'Rex', goodness: 10 } } };

    expect(await json(fetch(`${server.url}/pets/cached`))).toEqual(expected);
    expect(await json(fetch(`${server.url}/pets/cached`))).toEqual(expected);
    expect(cached.pet.__type).toBe('dog');
  });

  it('keeps the discriminator of a body that the action receives as it is', async () => {
    const body = { owner: 'Ann', pet: { __type: 'cat', name: 'Tom', indoor: true } };

    expect(await json(fetch(`${server.url}/pets/plain`, jsonRequest(body)))).toEqual({
      status: 200,
      body: { owner: body, isRequestBody: true, isInstance: false },
    });
  });

  it('builds the class that the discriminator names, request after request', async () => {
    const body = { owner: 'Ann', pet: { __type: 'dog', name: 'Rex', goodness: 10 } };

    for (let request = 0; request < 2; request++) {
      expect(await json(fetch(`${server.url}/pets/instance`, jsonRequest(body)))).toEqual({
        status: 200,
        body: { isCat: false, isDog: true },
      });
    }
  });
});
