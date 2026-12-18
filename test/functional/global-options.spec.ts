import { Body } from '../../src/decorators/body.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Post } from '../../src/decorators/post.decorator';
import type { RoutingControllersOptions } from '../../src/index';
import { drivers } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { jsonRequest } from '../utilities/requests';

describe.each(drivers)('routing-controllers global options on %s', (_driver, createServer) => {
  const user = { firstName: 'Umed', lastName: 'Khudoiberdiev' };
  let initializedUser: User | undefined;

  class User {
    firstName: string;
    lastName: string;

    getName(): string {
      return this.firstName + ' ' + this.lastName;
    }
  }

  @JsonController()
  class TestUserController {
    @Post('/users')
    postUsers(@Body() user: User): string {
      initializedUser = user;
      return '';
    }

    @Post(new RegExp('/(prefix|regex)/users'))
    postUsersWithRegex(@Body() user: User): string {
      initializedUser = user;
      return '';
    }
  }

  // The model has no validation rules: these tests are about transformation and routes only.
  function create(options: RoutingControllersOptions = {}): ReturnType<typeof createServer> {
    return createServer({ controllers: [TestUserController], validation: false, ...options });
  }

  beforeEach(() => {
    initializedUser = undefined;
  });

  describe('useClassTransformer default value', () => {
    const server = serve(() => create());

    it('useClassTransformer by default must be set to true', async () => {
      const response = await fetch(`${server.url}/users`, jsonRequest(user));
      expect(initializedUser).toBeInstanceOf(User);
      expect(response.status).toBe(200);
    });
  });

  describe('when useClassTransformer is set to true', () => {
    const server = serve(() => create({ classTransformer: true }));

    it('useClassTransformer is enabled', async () => {
      const response = await fetch(`${server.url}/users`, jsonRequest(user));
      expect(initializedUser).toBeInstanceOf(User);
      expect(response.status).toBe(200);
    });
  });

  describe('when useClassTransformer is set to false', () => {
    const server = serve(() => create({ classTransformer: false }));

    it('useClassTransformer is disabled', async () => {
      const response = await fetch(`${server.url}/users`, jsonRequest(user));
      expect(initializedUser).not.toBeInstanceOf(User);
      expect(initializedUser).toEqual(user);
      expect(response.status).toBe(200);
    });
  });

  describe('when routePrefix is used all controller routes should be appended by it', () => {
    const server = serve(() => create({ routePrefix: 'api' }));

    it('routePrefix is enabled', async () => {
      let response = await fetch(`${server.url}/api/users`, jsonRequest(user));
      expect(initializedUser).toBeInstanceOf(User);
      expect(response.status).toBe(200);

      initializedUser = undefined;
      response = await fetch(`${server.url}/api/regex/users`, jsonRequest(user));
      expect(initializedUser).toBeInstanceOf(User);
      expect(response.status).toBe(200);
    });
  });
});
