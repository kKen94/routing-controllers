import { Expose } from '@kken94/class-transformer';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { QueryParam } from '../../src/decorators/query-param.decorator';
import { ResponseClassTransformOptions } from '../../src/decorators/response-class-transform-options.decorator';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';

// The classes have no validation rules: these tests are about transformation only, so the servers run without
// validation.

class UserFilter {
  keyword: string;
}

class User {
  id: number;
  _firstName: string;
  _lastName: string;

  @Expose()
  get name(): string {
    return this._firstName + ' ' + this._lastName;
  }
}

function createUser(): User {
  const user = new User();
  user.id = 1;
  user._firstName = 'Umed';
  user._lastName = 'Khudoiberdiev';
  return user;
}

const FILTER = encodeURIComponent('{"keyword": "Um", "__somethingPrivate": "blablabla"}');

describe.each(drivers)('class-transformer options on %s', (_driver, create) => {
  let requestFilter: any;

  beforeEach(() => {
    requestFilter = undefined;
  });

  describe('should not use any options if not set', () => {
    @JsonController()
    class UserController {
      @Get('/user')
      getUsers(@QueryParam('filter') filter: UserFilter): User {
        requestFilter = filter;
        return createUser();
      }
    }

    const server = serve(() => create({ controllers: [UserController], validation: false }));

    it('technical wrapper', async () => {
      const response = await fetch(`${server.url}/user?filter=${FILTER}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        id: 1,
        _firstName: 'Umed',
        _lastName: 'Khudoiberdiev',
        name: 'Umed Khudoiberdiev',
      });
      expect(requestFilter).toBeInstanceOf(UserFilter);
      expect(requestFilter).toEqual({
        keyword: 'Um',
        __somethingPrivate: 'blablabla',
      });
    });
  });

  describe('should apply global options', () => {
    @JsonController()
    class ClassTransformUserController {
      @Get('/user')
      getUsers(@QueryParam('filter') filter: UserFilter): User {
        requestFilter = filter;
        return createUser();
      }
    }

    const server = serve(() =>
      create({
        controllers: [ClassTransformUserController],
        instanceToPlainOptions: {
          excludePrefixes: ['_'],
        },
        plainToInstanceOptions: {
          excludePrefixes: ['__'],
        },
        validation: false,
      }),
    );

    it('technical wrapper', async () => {
      const response = await fetch(`${server.url}/user?filter=${FILTER}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        id: 1,
        name: 'Umed Khudoiberdiev',
      });
      expect(requestFilter).toBeInstanceOf(UserFilter);
      expect(requestFilter).toEqual({
        keyword: 'Um',
      });
    });
  });

  describe('should apply local options', () => {
    @JsonController()
    class ClassTransformUserController {
      @Get('/user')
      @ResponseClassTransformOptions({ excludePrefixes: ['_'] })
      getUsers(@QueryParam('filter', { transform: { excludePrefixes: ['__'] } }) filter: UserFilter): User {
        requestFilter = filter;
        return createUser();
      }
    }

    const server = serve(() => create({ controllers: [ClassTransformUserController], validation: false }));

    it('technical wrapper', async () => {
      const response = await fetch(`${server.url}/user?filter=${FILTER}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        id: 1,
        name: 'Umed Khudoiberdiev',
      });
      expect(requestFilter).toBeInstanceOf(UserFilter);
      expect(requestFilter).toEqual({
        keyword: 'Um',
      });
    });
  });
});
