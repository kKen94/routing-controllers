import express from 'express';
import Koa from 'koa';
import { Authorized } from '../../src/decorators/authorized.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { HttpCode } from '../../src/decorators/http-code.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Method } from '../../src/decorators/method.decorator';
import { OnNull } from '../../src/decorators/on-null.decorator';
import { OnUndefined } from '../../src/decorators/on-undefined.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { State } from '../../src/decorators/state.decorator';
import { UploadedFile } from '../../src/decorators/uploaded-file.decorator';
import { UploadedFiles } from '../../src/decorators/uploaded-files.decorator';
import { AuthorizationCheckerNotDefinedError } from '../../src/error/authorization-checker-not-defined-error';
import { ParamConfigurationError } from '../../src/error/param-configuration-error';
import { NotFoundError } from '../../src/http-error/not-found-error';
import { createExpressServer, useExpressServer } from '../../src/express';
import { createKoaServer, useKoaServer } from '../../src/koa';
import type { ActionType } from '../../src/interfaces/action-type.type';
import { drivers } from '../utilities/drivers';
import { listen } from '../utilities/listen';

// What a driver cannot do stops the server at startup, with the fix, instead of failing on each request.

@JsonController('/authorized')
class AuthorizedController {
  @Get('/open')
  open(): string {
    return 'open';
  }

  @Get('/')
  @Authorized()
  get(): string {
    return 'secret';
  }
}

@JsonController('/upload')
class UploadController {
  @Post('/')
  upload(@UploadedFile('file') file: unknown, @UploadedFiles('files') files: unknown[]): unknown {
    return { file, files };
  }
}

@JsonController('/state')
class StateController {
  @Get('/')
  get(@State('user') user: string): string {
    return user;
  }
}

describe.each(drivers)('startup checks on %s', (driver, create) => {
  it('stops on @Authorized() without an authorizationChecker', () => {
    expect(() => create({ controllers: [AuthorizedController] })).toThrow(AuthorizationCheckerNotDefinedError);
    expect(() => create({ controllers: [AuthorizedController] })).toThrow(
      '@Authorized() needs the authorizationChecker option',
    );
    expect(() => create({ controllers: [AuthorizedController], authorizationChecker: () => true })).not.toThrow();
  });

  it('stops on an action whose method the router has no route method for', () => {
    @JsonController('/brew')
    class BrewController {
      // A method that TypeScript rejects, as JavaScript code or a cast could give it.
      @Method('brew' as ActionType, '/')
      brew(): string {
        return 'coffee';
      }
    }

    expect(() => create({ controllers: [BrewController] })).toThrow(TypeError);
    expect(() => create({ controllers: [BrewController] })).toThrow(
      `${driver === 'express' ? 'Express' : '@koa/router'} has no route method for brew actions.`,
    );
  });

  it('stops on uploads without the upload module', () => {
    let error: unknown;
    try {
      create({ controllers: [UploadController] });
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(ParamConfigurationError);
    const problems = (error as ParamConfigurationError).problems;
    expect(problems.map(problem => problem.decorator)).toEqual(["@UploadedFile('file')", "@UploadedFiles('files')"]);
    expect(problems[0]?.message).toContain(
      driver === 'express' ? "import multer from 'multer'" : "import multer from '@koa/multer'",
    );
  });
});

describe('@State()', () => {
  it('works on Koa', () => {
    expect(() => createKoaServer({ controllers: [StateController] })).not.toThrow();
  });

  // The state holds the values of the application, as the session does: a class without rules is no problem until
  // the parameter asks for validation, and then the fixes include its validate option.
  it('is not validated by default on Koa, and offers its validate option as a fix', () => {
    class Account {
      name: string;
    }

    @JsonController('/accounts')
    class AccountController {
      @Get('/')
      get(@State('account') account: Account): Account {
        return account;
      }

      @Get('/validated')
      validated(@State('account', { validate: true }) account: Account): Account {
        return account;
      }
    }

    let error: unknown;
    try {
      createKoaServer({ controllers: [AccountController] });
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(ParamConfigurationError);
    expect((error as ParamConfigurationError).problems).toEqual([
      {
        className: 'AccountController',
        method: 'validated',
        index: 0,
        decorator: "@State('account')",
        message:
          'Account has no validation rules, so with forbidUnknownValues every request would get a 400 ' +
          '(unknownValue): add rules to Account, set `validate: false` on the parameter, or set ' +
          '`validation: { forbidUnknownValues: false }`.',
      },
    ]);
  });

  it('stops the Express driver, which has no state', () => {
    let error: unknown;
    try {
      createExpressServer({ controllers: [StateController] });
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(ParamConfigurationError);
    expect((error as ParamConfigurationError).problems[0]?.message).toBe(
      '@State() reads the state of a Koa context, which Express does not have: keep the values of a request in ' +
        'response.locals, and read them through @Res().',
    );
  });
});

describe('the modules the drivers take', () => {
  it.each([
    ['express', 'the cors package', 'cors', () => createExpressServer({ cors: true as never })],
    ['koa', '@koa/cors', '@koa/cors', () => createKoaServer({ cors: true as never })],
  ])('stop the %s driver when cors is not a middleware', (_driver, source, name, create) => {
    expect(create).toThrow(
      new TypeError(
        `The cors option takes a middleware, such as cors() from ${source}: import cors from '${name}', then ` +
          '{ cors: cors() } or { cors: cors(corsOptions) }.',
      ),
    );
  });

  it.each([
    ['express', () => createExpressServer({ multer: { storage: 'memory' } as never })],
    ['koa', () => createKoaServer({ multer: { storage: 'memory' } as never })],
  ])('stop the %s driver when multer is not the module', (_driver, create) => {
    expect(create).toThrow(TypeError);
    expect(create).toThrow('The multer option takes');
  });
});

describe('the server factories without options', () => {
  it.each([
    ['createExpressServer', () => createExpressServer()],
    ['createKoaServer', () => createKoaServer()],
    ['useExpressServer', () => useExpressServer(express())],
    ['useKoaServer', () => useKoaServer(new Koa())],
  ])('%s starts a server with no routes', async (_name, create) => {
    const server = await listen(create());
    try {
      expect((await fetch(`${server.url}/anything`)).status).toBe(404);
    } finally {
      await server.close();
    }
  });
});

describe('status codes of the response decorators', () => {
  it.each([99, 1000, 200.5, Number.NaN, '201'])('rejects %p at decoration time', code => {
    const needs = 'needs an integer status code from 100 to 999';
    expect(() => HttpCode(code as number)).toThrow(new TypeError(`@HttpCode() ${needs}, not ${String(code)}.`));
    expect(() => OnNull(code as number)).toThrow(
      new TypeError(`@OnNull() ${needs} or an error class, not ${String(code)}.`),
    );
    expect(() => OnUndefined(code as number)).toThrow(
      new TypeError(`@OnUndefined() ${needs} or an error class, not ${String(code)}.`),
    );
  });

  it('accepts integer codes from 100 to 999, and error classes for OnNull() and OnUndefined()', () => {
    expect(() => HttpCode(100)).not.toThrow();
    expect(() => HttpCode(999)).not.toThrow();
    expect(() => OnNull(204)).not.toThrow();
    expect(() => OnUndefined(NotFoundError)).not.toThrow();
  });
});
