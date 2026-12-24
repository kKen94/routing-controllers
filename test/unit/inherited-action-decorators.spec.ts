import { ActionParameterHandler } from '../../src/driver/action-parameter-handler';
import {
  Authorized,
  Body,
  ContentType,
  getMetadataArgsStorage,
  Header,
  HttpCode,
  JsonController,
  Param,
  Post,
  QueryParam,
  Req,
  UseAfter,
  UseBefore,
  UseInterceptor,
} from '../../src';
import { ExpressDriver } from '../../src/express';
import { MetadataBuilder } from '../../src/metadata-builder/metadata-builder';
import { defined } from '../utilities/defined';
import { actionsOf } from '../utilities/metadata';

// The first two tests are based on #1558 by lfhwnqe (https://github.com/lfhwnqe), for issue #1538 by
// mschmitz-personal (https://github.com/mschmitz-personal). Each kind of metadata of an inherited action comes from the
// nearest class that declares it.
describe('inherited action decorators (#1538)', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  it('injects inherited parameters and retains method decorators for sibling controllers', async () => {
    const middleware = (_request: any, _response: any, next: () => void) => next();
    const interceptor = (_action: any, result: any) => result;
    class Base {
      label = 'base';

      @Post('/:id')
      @HttpCode(201)
      @UseBefore(middleware)
      @UseInterceptor(interceptor)
      save(@Param('id') id: string, @Body() body: object, @Req() request: any) {
        return { id, body, method: request.method, label: this.label };
      }
    }
    class Intermediate extends Base {}
    @JsonController('/first')
    class First extends Intermediate {
      override label = 'first';
    }
    @JsonController('/second')
    class Second extends Base {
      override label = 'second';
    }

    const controllers = new MetadataBuilder({}).buildControllerMetadata([First, Second]);
    for (const [index, controller] of controllers.entries()) {
      const action = defined(controller.actions[0], 'The action');
      expect(action.params.map(param => param.type).sort()).toEqual(['body', 'param', 'request']);
      expect(action.isBodyUsed).toBe(true);
      expect(action.successHttpCode).toBe(201);
      expect(action.uses[0]?.middleware).toBe(middleware);
      expect(action.interceptors[0]?.interceptor).toBe(interceptor);
      expect(action.target).toBe(controller.target);
      const request = { method: 'POST', params: { id: '42' }, body: { value: 1 } };
      const handler = new ActionParameterHandler(new ExpressDriver());
      const params = await Promise.all(
        action.params
          .slice()
          .sort((a, b) => a.index - b.index)
          .map(param => handler.handle({ request, response: {} }, param)),
      );
      expect(action.callMethod(params, { request, response: {} })).toEqual({
        id: '42',
        body: { value: 1 },
        method: 'POST',
        label: index === 0 ? 'first' : 'second',
      });
    }
    expect(getMetadataArgsStorage().actions[0]?.target).toBe(Base);
  });

  it('uses the nearest decorated override without inheriting the base signature', () => {
    class Base {
      @Post('/base/:id')
      @HttpCode(201)
      save(@Param('id') value: any) {
        return value;
      }
    }
    @JsonController('/child')
    class Child extends Base {
      @Post('/override')
      @HttpCode(202)
      override save(@Body() value: any) {
        return value;
      }
    }
    const actions = actionsOf(Child);
    expect(actions).toHaveLength(1);
    expect(actions[0]?.route).toBe('/override');
    expect(actions[0]?.successHttpCode).toBe(202);
    expect(actions[0]?.params.map(param => param.type)).toEqual(['body']);
  });

  it('starts a new action where the route is declared again, with nothing of the action of the base', () => {
    const middleware = (_request: any, _response: any, next: () => void) => next();
    class Base {
      @Post('/base/:id')
      @HttpCode(201)
      @UseBefore(middleware)
      @Authorized('editor')
      save(@Param('id') value: any) {
        return value;
      }
    }
    @JsonController()
    class Child extends Base {
      @Post('/override')
      override save(value: any) {
        return value;
      }
    }

    const [action, ...others] = actionsOf(Child);

    expect(others).toEqual([]);
    expect(action?.route).toBe('/override');
    expect(action?.successHttpCode).toBeUndefined();
    expect(action?.uses).toEqual([]);
    expect(action?.isAuthorizedUsed).toBe(false);
    expect(action?.params).toEqual([]);
  });

  it('keeps the route and parameters of the base when an override adds only @HttpCode (an edge case of #1558)', () => {
    class Base {
      @Post('/items/:id')
      @HttpCode(201)
      save(@Param('id') id: string) {
        return id;
      }
    }
    @JsonController()
    class Child extends Base {
      @HttpCode(202)
      override save(id: string) {
        return `child ${id}`;
      }
    }

    const [action] = actionsOf(Child);

    expect(action?.route).toBe('/items/:id');
    expect(action?.successHttpCode).toBe(202);
    expect(action?.params.map(param => param.name)).toEqual(['id']);
    expect(action?.callMethod(['7'], { request: {}, response: {} })).toBe('child 7');
  });

  it('takes the parameters from the nearest class that decorates them, through two levels', () => {
    class Base {
      @Post('/numbers')
      save(@QueryParam('n') n: number): unknown {
        return n;
      }
    }
    class Middle extends Base {
      override save(@QueryParam('m') m: any, @Body() body?: any): unknown {
        return [m, body];
      }
    }
    @JsonController()
    class Leaf extends Middle {}
    @JsonController()
    class Sibling extends Base {
      override save(n: number): unknown {
        return n;
      }
    }

    const [leaf] = actionsOf(Leaf);
    const [sibling] = actionsOf(Sibling);

    // Middle replaces the parameters as a whole, with its own types.
    expect(leaf?.params.map(param => [param.name, param.targetType])).toEqual([
      ['m', Object],
      [undefined, Object],
    ]);
    // An override without parameter decorators keeps those of the base, with the types the base declares.
    expect(sibling?.params.map(param => [param.name, param.targetType])).toEqual([['n', Number]]);
  });

  it('merges the response handlers by kind, and each header by its name', () => {
    class Base {
      @Post('/greeting')
      @Header('X-Greeting', 'base')
      @Header('Cache-Control', 'no-store')
      @ContentType('text/plain')
      greet() {
        return 'hello';
      }
    }
    @JsonController()
    class Child extends Base {
      @Header('x-greeting', 'child')
      override greet() {
        return 'hi';
      }
    }

    const [action] = actionsOf(Child);

    expect(action?.headers).toEqual({
      'Content-type': 'text/plain',
      'x-greeting': 'child',
      'Cache-Control': 'no-store',
    });
  });

  it('takes the middlewares that run before and after, and the interceptors, each from the nearest class', () => {
    const before = (_request: any, _response: any, next: () => void) => next();
    const after = (_request: any, _response: any, next: () => void) => next();
    const nearer = (_request: any, _response: any, next: () => void) => next();
    const interceptor = (_action: any, result: any) => result;
    class Base {
      @Post('/uses')
      @UseBefore(before)
      @UseAfter(after)
      @UseInterceptor(interceptor)
      save() {
        return 'saved';
      }
    }
    @JsonController()
    class Child extends Base {
      @UseBefore(nearer)
      override save() {
        return 'child';
      }
    }

    const [action] = actionsOf(Child);

    expect(action?.uses.map(use => [use.middleware, use.afterAction])).toEqual([
      [nearer, false],
      [after, true],
    ]);
    expect(action?.interceptors.map(use => use.interceptor)).toEqual([interceptor]);
  });

  it('inherits the decorators of undecorated base classes, the nearest winning', () => {
    const baseMiddleware = (_request: any, _response: any, next: () => void) => next();
    const childMiddleware = (_request: any, _response: any, next: () => void) => next();
    const interceptor = (_action: any, result: any) => result;
    @Authorized('admin')
    @UseBefore(baseMiddleware)
    @UseInterceptor(interceptor)
    class Base {
      @Post('/secured')
      @Authorized('editor')
      save() {
        return 'saved';
      }
    }
    @JsonController('/plain')
    class Plain extends Base {}
    @JsonController('/own')
    @UseBefore(childMiddleware)
    class Own extends Base {}

    const [plain, own] = new MetadataBuilder({}).buildControllerMetadata([Plain, Own]);

    expect(plain?.uses.map(use => use.middleware)).toEqual([baseMiddleware]);
    expect(plain?.interceptors.map(use => use.interceptor)).toEqual([interceptor]);
    expect(plain?.authorizedRoles).toEqual(['admin']);
    expect(plain?.actions[0]?.authorizedRoles).toEqual(['admin', 'editor']);
    expect(own?.uses.map(use => use.middleware)).toEqual([childMiddleware]);
    expect(own?.interceptors.map(use => use.interceptor)).toEqual([interceptor]);
  });
});
