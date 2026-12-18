import { Expose } from '@kken94/class-transformer';
import { Length } from '@kken94/class-validator';
import express from 'express';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { QueryParam } from '../../src/decorators/query-param.decorator';
import { ResponseClassTransformOptions } from '../../src/index';
import { useExpressServer } from '../../src/express';
import type { ExpressServerOptions } from '../../src/express';
import { serve } from '../utilities/listen';

// Express 5 parses query strings with the simple parser by default; these tests send nested query objects, which need
// the extended one, set on the application as Express documents.
function createExtendedQueryServer(options: ExpressServerOptions): express.Application {
  const app = express();
  app.set('query parser', 'extended');
  return useExpressServer(app, options);
}

/**
 * The query string of a nested `filter` object, in the bracket syntax of the extended parser.
 */
function filterQuery(filter: Record<string, string>): string {
  return new URLSearchParams(
    Object.entries(filter).map(([key, value]): [string, string] => [`filter[${key}]`, value]),
  ).toString();
}

class UserFilter {
  @Length(5, 15)
  keyword: string;
}

class UserModel {
  id: number;
  _firstName: string;
  _lastName: string;

  @Expose()
  get name(): string {
    return this._firstName + ' ' + this._lastName;
  }
}

function createUser(): UserModel {
  const user = new UserModel();
  user.id = 1;
  user._firstName = 'Umed';
  user._lastName = 'Khudoiberdiev';
  return user;
}

describe('class-validator options', () => {
  let requestFilter: UserFilter | undefined;

  beforeEach(() => {
    requestFilter = undefined;
  });

  describe('no options', () => {
    @JsonController()
    class UserController {
      @Get('/user')
      getUsers(@QueryParam('filter') filter: UserFilter): UserModel {
        requestFilter = filter;
        return createUser();
      }
    }

    const server = serve(() => createExtendedQueryServer({ controllers: [UserController], validation: false }));

    it('should not use any options if not set', async () => {
      const response = await fetch(
        `${server.url}/user?${filterQuery({ keyword: 'Um', __somethingPrivate: 'blablabla' })}`,
      );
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

  describe('global options', () => {
    describe('should merge local validation options with global validation options prioritizing local', () => {
      @JsonController()
      class ClassTransformUserController {
        @Get('/user')
        getUsers(@QueryParam('filter', { validate: { skipMissingProperties: false } }) filter: UserFilter): UserModel {
          requestFilter = filter;
          return createUser();
        }
      }

      const server = serve(() =>
        createExtendedQueryServer({
          controllers: [ClassTransformUserController],
          validation: {
            whitelist: true,
            skipMissingProperties: true,
          },
        }),
      );

      it(`succeed`, async () => {
        const response = await fetch(
          `${server.url}/user?${filterQuery({
            keyword: 'aValidKeyword',
            notKeyword: 'Um',
            __somethingPrivate: 'blablabla',
          })}`,
        );
        expect(response.status).toBe(200);
        expect(requestFilter).toEqual({
          keyword: 'aValidKeyword',
        });
      });
    });

    describe('should pass the valid param after validation', () => {
      @JsonController()
      class UserController {
        @Get('/user')
        getUsers(@QueryParam('filter') filter: UserFilter): UserModel {
          requestFilter = filter;
          return createUser();
        }
      }

      const server = serve(() => createExtendedQueryServer({ controllers: [UserController], validation: true }));

      it(`succeed`, async () => {
        const response = await fetch(
          `${server.url}/user?${filterQuery({
            keyword: 'aValidKeyword',
            notKeyword: 'Um',
            __somethingPrivate: 'blablabla',
          })}`,
        );

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
          id: 1,
          _firstName: 'Umed',
          _lastName: 'Khudoiberdiev',
        });
        expect(requestFilter).toBeInstanceOf(UserFilter);
        expect(requestFilter).toMatchObject({
          keyword: 'aValidKeyword',
          __somethingPrivate: 'blablabla',
        });
      });

      it('should contain param name on validation failed', async () => {
        const response = await fetch(
          `${server.url}/user?${filterQuery({ keyword: 'Um', __somethingPrivate: 'blablabla' })}`,
        );
        expect(response.status).toBe(400);
        expect(await response.json()).toHaveProperty(['errors', 0, 'property'], 'keyword');
      });
    });
  });

  describe('local options', () => {
    @JsonController()
    class ClassTransformUserController {
      @Get('/user')
      @ResponseClassTransformOptions({ excludePrefixes: ['_'] })
      getUsers(@QueryParam('filter', { transform: { excludePrefixes: ['__'] } }) filter: UserFilter): UserModel {
        requestFilter = filter;
        return createUser();
      }
    }

    const server = serve(() =>
      createExtendedQueryServer({ controllers: [ClassTransformUserController], validation: false }),
    );

    it('should apply local options', async () => {
      const response = await fetch(
        `${server.url}/user?${filterQuery({ keyword: 'Um', __somethingPrivate: 'blablabla' })}`,
      );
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
