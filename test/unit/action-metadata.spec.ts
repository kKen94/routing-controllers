import { ActionMetadata, Controller, ControllerMetadata, Get, JsonController, ParamMetadata, Post } from '../../src';
import type { AnyClass } from '../../src';
import { actionsOf } from '../utilities/metadata';

// An ActionMetadata built outside the metadata builder, as a driver or a tool of the application can build one, and
// the full routes of the actions that the metadata builder builds.

class ReportController {
  list(): string[] {
    return [];
  }
}

@JsonController('/users/')
class TrailingSlashController {
  @Get('/list')
  list(): string[] {
    return [];
  }

  @Get()
  all(): string[] {
    return [];
  }

  @Post('/')
  create(): string {
    return 'created';
  }

  @Get(/^(?<id>\d+)$/)
  one(): string {
    return 'one';
  }

  @Get(/^\/(?<name>[a-z]+)$/)
  named(): string {
    return 'named';
  }
}

@Controller()
class RootController {
  @Get()
  root(): string {
    return 'root';
  }
}

@Controller('/')
class RootSlashController {
  @Get()
  root(): string {
    return 'root';
  }
}

/**
 * The full routes of the actions of a controller, then the routes that the drivers register for them without a prefix
 * and under '/api'.
 */
function routesOf(controller: AnyClass): (string | RegExp)[][] {
  const actions = actionsOf(controller);
  return [
    actions.map(action => action.fullRoute),
    actions.map(action => action.fullRouteWithPrefix('')),
    actions.map(action => action.fullRouteWithPrefix('/api')),
  ];
}

describe('ActionMetadata', () => {
  const controller = new ControllerMetadata({ target: ReportController, type: 'json' });

  it('has empty options when its metadata args have none, so that its parameters can be created', () => {
    const action = new ActionMetadata(controller, { target: ReportController, method: 'list', type: 'get' }, {});

    expect(action.options).toEqual({});
    const param = new ParamMetadata(action, {
      type: 'query',
      object: ReportController.prototype,
      method: 'list',
      index: 0,
      name: 'from',
    });
    expect(param.buildsInstance).toBe(true);
  });

  it('takes the options of its metadata args', () => {
    const action = new ActionMetadata(
      controller,
      { target: ReportController, method: 'list', type: 'get', options: { transformRequest: false } },
      {},
    );

    expect(action.options).toEqual({ transformRequest: false });
    const param = new ParamMetadata(action, {
      type: 'body',
      object: ReportController.prototype,
      method: 'list',
      index: 0,
    });
    expect(param.buildsInstance).toBe(false);
    expect(param.name).toBeUndefined();
  });
});

describe('the full routes of the actions', () => {
  it('keep one slash between the base route and the route, and the trailing slash of a base route without a route', () => {
    const [full, registered, prefixed] = routesOf(TrailingSlashController);

    expect(full?.slice(0, 3)).toEqual(['/users/list', '/users/', '/users/']);
    expect(registered).toEqual(full);
    expect(prefixed?.slice(0, 3)).toEqual(['/api/users/list', '/api/users/', '/api/users/']);
  });

  it('compose a regular expression with one slash behind the base route, with or without a slash of its own', () => {
    const [full, registered, prefixed] = routesOf(TrailingSlashController).map(routes => routes.slice(3) as RegExp[]);

    for (const [routes, prefix] of [
      [full, ''],
      [registered, ''],
      [prefixed, '/api'],
    ] as const) {
      const answers = ['/users/42', '/users/abc', '/users42', '/usersabc', '/users//42', '/users//abc'].map(path =>
        routes?.map(route => route.test(`${prefix}${path}`)),
      );
      expect(answers).toEqual([
        [true, false],
        [false, true],
        [false, false],
        [false, false],
        [false, false],
        [false, false],
      ]);
    }
  });

  it('are / for the root, whose path under the prefix is the prefix, with the slash that the base route has', () => {
    expect(routesOf(RootController)).toEqual([['/'], ['/'], ['/api']]);
    expect(routesOf(RootSlashController)).toEqual([['/'], ['/'], ['/api/']]);
  });
});
