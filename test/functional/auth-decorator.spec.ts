import { Authorized } from '../../src/decorators/authorized.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { NotAcceptableError } from '../../src/index';
import type { AuthorizationChecker } from '../../src/index';
import { drivers } from '../utilities/drivers';
import type { ServerFactory } from '../utilities/drivers';
import { serve } from '../utilities/listen';
import { later } from '../utilities/requests';
import { problem } from '../utilities/problems';

@JsonController()
class AuthController {
  @Authorized()
  @Get('/auth1')
  auth1(): unknown {
    return { test: 'auth1' };
  }

  @Authorized(['role1'])
  @Get('/auth2')
  auth2(): unknown {
    return { test: 'auth2' };
  }

  @Authorized()
  @Get('/auth3')
  auth3(): Promise<unknown> {
    return later({ test: 'auth3' });
  }
}

function serveWith(create: ServerFactory, authorizationChecker: AuthorizationChecker): { readonly url: string } {
  return serve(() => create({ controllers: [AuthController], authorizationChecker }));
}

describe.each(drivers)('@Authorized() on %s', (_driver, create) => {
  describe('with a checker that lets the error of a wrong token through', () => {
    const server = serveWith(create, () => Promise.reject(new Error('signature verification failed')));

    it('answers a 500 that says nothing of it', async () => {
      const response = await fetch(`${server.url}/auth1`);
      expect(response.status).toBe(500);
      expect(await response.text()).not.toContain('signature');
    });
  });

  describe('Controller responds with value when Authorization succeeds (async)', () => {
    const server = serveWith(create, () => later(true));

    it('without roles', async () => {
      const response = await fetch(`${server.url}/auth1`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ test: 'auth1' });
    });

    it('with roles', async () => {
      const response = await fetch(`${server.url}/auth2`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ test: 'auth2' });
    });

    it('async', async () => {
      const response = await fetch(`${server.url}/auth3`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ test: 'auth3' });
    });
  });

  describe('Controller responds with value when Authorization succeeds (sync)', () => {
    const server = serveWith(create, () => true);

    it('without roles', async () => {
      const response = await fetch(`${server.url}/auth1`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ test: 'auth1' });
    });

    it('with roles', async () => {
      const response = await fetch(`${server.url}/auth2`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ test: 'auth2' });
    });

    it('async', async () => {
      const response = await fetch(`${server.url}/auth3`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ test: 'auth3' });
    });
  });

  describe('Authorized Decorators Http Status Code', () => {
    const server = serveWith(create, () => false);

    it('without roles', async () => {
      expect((await fetch(`${server.url}/auth1`)).status).toBe(401);
    });

    it('with roles', async () => {
      expect((await fetch(`${server.url}/auth2`)).status).toBe(403);
    });
  });

  // Only true allows a request: a checker that returns anything else, as JavaScript code or a cast lets it, such as
  // the user it found or a string, denies it instead of opening the routes.
  describe.each([
    ['the string "false"', 'false'],
    ['the string "no"', 'no'],
    ['an empty array', []],
    ['an empty object', {}],
    ['the number 1', 1],
    ['a user', { id: 1, roles: ['role1'] }],
  ])('a checker that returns %s', (_label, value) => {
    describe('at once', () => {
      const server = serveWith(create, () => value as unknown as boolean);

      it('denies a request to an action without roles with a 401', async () => {
        const response = await fetch(`${server.url}/auth1`);
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual(problem(401, 'AuthorizationRequiredError', 'Authorization is required.'));
      });

      it('denies a request to an action with roles with a 403', async () => {
        const response = await fetch(`${server.url}/auth2`);
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual(problem(403, 'AccessDeniedError', 'Access is denied.'));
      });
    });

    describe('through a promise', () => {
      const server = serveWith(create, () => later(value as unknown as boolean));

      it('denies the requests', async () => {
        expect((await fetch(`${server.url}/auth1`)).status).toBe(401);
        expect((await fetch(`${server.url}/auth2`)).status).toBe(403);
        expect((await fetch(`${server.url}/auth3`)).status).toBe(401);
      });
    });
  });

  describe('Authorization checker allows to throw (async)', () => {
    const server = serveWith(create, async () => {
      await later(undefined);
      throw new NotAcceptableError('Custom Error');
    });

    it('custom errors', async () => {
      const response = await fetch(`${server.url}/auth1`);
      expect(response.status).toBe(406);
      expect(await response.json()).toEqual(problem(406, 'NotAcceptableError', 'Custom Error'));
    });
  });

  describe('Authorization checker allows to throw (sync)', () => {
    const server = serveWith(create, () => {
      throw new NotAcceptableError('Custom Error');
    });

    it('custom errors', async () => {
      const response = await fetch(`${server.url}/auth1`);
      expect(response.status).toBe(406);
      expect(await response.json()).toEqual(problem(406, 'NotAcceptableError', 'Custom Error'));
    });
  });
});
