import { IsString, MinLength } from '@kken94/class-validator';
import {
  Action,
  AnyClass,
  Authorized,
  Body,
  Get,
  getMetadataArgsStorage,
  HttpCode,
  JsonController,
  Param,
  Post,
  QueryParam,
  RoutingControllersOptions,
  UseBefore,
} from '../../src';
import { createExpressServer } from '../../src/express';
import { createKoaServer } from '../../src/koa';
import { Listening, listen } from '../utilities/listen';

// Inherited actions answer as the actions of their own controller (#1538), on both drivers.

class Item {
  @IsString()
  @MinLength(3)
  name: string;
}

// A middleware for both drivers: Express passes (request, response, next), Koa (context, next).
function marker(name: string) {
  return (...args: any[]): unknown => {
    if (args.length === 3) args[1].setHeader('x-marker', name);
    else args[0].set('x-marker', name);
    return args[args.length - 1]();
  };
}

function defineControllers(): AnyClass[] {
  @Authorized('admin')
  @UseBefore(marker('base class'))
  class Base {
    label = 'base';

    @Post('/:id')
    @HttpCode(201)
    @Authorized('editor')
    save(@Param('id') id: number, @Body() item: Item, @QueryParam('flag') flag: boolean): unknown {
      return { id, isItem: item instanceof Item, name: item.name, flag, label: this.label };
    }

    @Get('/code')
    @HttpCode(200)
    code(): unknown {
      return { code: this.label };
    }
  }

  class Middle extends Base {}

  @JsonController('/first')
  class First extends Middle {
    override label = 'first';

    @HttpCode(202)
    override code(): unknown {
      return { code: 'first override' };
    }
  }

  @JsonController('/second')
  class Second extends Base {
    override label = 'second';
  }

  return [First, Second];
}

const drivers: [string, (options: RoutingControllersOptions) => any][] = [
  ['express', options => createExpressServer(options)],
  ['koa', options => createKoaServer(options)],
];

describe.each(drivers)('inherited actions on %s', (driver, create) => {
  let server: Listening;
  const checkedRoles: string[][] = [];

  beforeAll(async () => {
    getMetadataArgsStorage().reset();
    server = await listen(
      create({
        controllers: defineControllers(),
        authorizationChecker: (action: Action, roles: string[]) => {
          checkedRoles.push(roles);
          const { headers } = action.request as { headers: Record<string, string | undefined> };
          const granted = (headers['x-roles'] ?? '').split(',');
          return roles.every(role => granted.includes(role));
        },
      }),
    );
  });

  afterAll(() => server.close());

  beforeEach(() => (checkedRoles.length = 0));

  const save = (path: string, body: unknown, roles = 'admin,editor') =>
    fetch(`${server.url}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-roles': roles },
      body: JSON.stringify(body),
    });

  it('gives an action inherited through two levels its parameters, code, middleware and controller', async () => {
    const response = await save('/first/7?flag=true', { name: 'valid' });

    expect(response.status).toBe(201);
    expect(response.headers.get('x-marker')).toBe('base class');
    expect(await response.json()).toEqual({ id: 7, isItem: true, name: 'valid', flag: true, label: 'first' });
    expect(checkedRoles).toEqual([['admin', 'editor']]);
  });

  it('validates the body of an inherited action', async () => {
    const response = await save('/second/7', { name: 1 });

    expect(response.status).toBe(400);
    expect(((await response.json()) as any).errors[0].property).toBe('name');
  });

  it('checks the roles of the base class and method on an inherited action', async () => {
    expect((await save('/second/7', { name: 'valid' }, 'admin')).status).toBe(403);
  });

  it('uses the @HttpCode of an override without a route, and the route of the base', async () => {
    const first = await fetch(`${server.url}/first/code`, { headers: { 'x-roles': 'admin' } });
    const second = await fetch(`${server.url}/second/code`, { headers: { 'x-roles': 'admin' } });

    expect(first.status).toBe(202);
    expect(await first.json()).toEqual({ code: 'first override' });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ code: 'second' });
  });
});
