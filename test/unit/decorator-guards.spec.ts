import {
  Authorized,
  Body,
  createParamDecorator,
  Get,
  getMetadataArgsStorage,
  HttpCode,
  Interceptor,
  JsonController,
  Param,
  QueryParam,
  RoutePrefix,
  UseAfter,
  UseBefore,
  UseInterceptor,
} from '../../src';
import * as library from '../../src';
import * as openapi from '../../src/openapi';

// The decorators run with legacy decorators only. TypeScript rejects most misplaced decorators at compile time
// (test/types); these are the cases that compile, or that JavaScript and other compilers allow, and that the
// decorators reject when the class is defined, before they record anything.
describe('decorator guards', () => {
  beforeEach(() => getMetadataArgsStorage().reset());

  // The decorators as JavaScript applies them, without the checks of TypeScript.
  const apply = (decorator: unknown, ...args: unknown[]): unknown =>
    (decorator as (...a: unknown[]) => unknown)(...args);
  const methodDescriptor = { value: () => undefined, writable: true, enumerable: false, configurable: true };

  describe('standard decorators', () => {
    it('rejects a class decorator applied as a standard decorator, with the settings to use', () => {
      class StandardController {}

      expect(() => apply(JsonController(), StandardController, { kind: 'class', name: 'StandardController' })).toThrow(
        new TypeError(
          '@JsonController() was applied as a standard decorator. @kken94/routing-controllers works with the ' +
            'decorators of "experimentalDecorators": true and "emitDecoratorMetadata": true in tsconfig.json; with ' +
            'swc, jsc.transform.legacyDecorator and jsc.transform.decoratorMetadata; with Babel, ' +
            '@babel/plugin-proposal-decorators with version "legacy" and babel-plugin-transform-typescript-metadata.',
        ),
      );
      expect(getMetadataArgsStorage().controllers).toHaveLength(0);
      expect(() => apply(RoutePrefix('/admin'), StandardController, { kind: 'class' })).toThrow(
        '@RoutePrefix() was applied as a standard decorator.',
      );
      expect(getMetadataArgsStorage().routePrefixes).toHaveLength(0);
    });

    it('rejects method and class-or-method decorators applied as standard decorators', () => {
      const context = { kind: 'method', name: 'list', static: false, private: false };

      expect(() => apply(Get('/'), () => undefined, context)).toThrow('@Get() was applied as a standard decorator.');
      expect(() => apply(HttpCode(201), () => undefined, context)).toThrow(
        '@HttpCode() was applied as a standard decorator.',
      );
      expect(() => apply(Authorized(), () => undefined, context)).toThrow(
        '@Authorized() was applied as a standard decorator.',
      );
      expect(getMetadataArgsStorage().actions).toHaveLength(0);
      expect(getMetadataArgsStorage().responseHandlers).toHaveLength(0);
    });
  });

  describe('members that cannot be actions', () => {
    it('rejects a route on a static method', () => {
      expect(() => {
        class StaticController {
          @Get('/')
          static list(): string[] {
            return [];
          }
        }
        return StaticController;
      }).toThrow(
        new TypeError('@Get() cannot decorate the static method StaticController.list: actions are instance methods.'),
      );
    });

    it('rejects a route on an accessor', () => {
      expect(() => {
        class AccessorController {
          @Get('/')
          get list(): string[] {
            return [];
          }
        }
        return AccessorController;
      }).toThrow(
        new TypeError('@Get() decorates the methods of controllers, not the accessor AccessorController.list.'),
      );
    });

    it('rejects a route on a method with a symbol name', () => {
      const list = Symbol('list');
      expect(() => {
        class SymbolController {
          @Get('/')
          [list](): string[] {
            return [];
          }
        }
        return SymbolController;
      }).toThrow(
        new TypeError('@Get() cannot decorate the method SymbolController.Symbol(list): actions need a string name.'),
      );
    });

    it('rejects a parameter decorator on a parameter of a method with a symbol name', () => {
      const find = Symbol('find');
      class SymbolParamController {
        [find](q: string): string {
          return q;
        }
      }
      // Applied by hand, with the arguments of experimentalDecorators: the TypeScript output for a decorated parameter
      // of a computed method name inside a function refers to a variable it does not declare.
      expect(() => QueryParam('q')(SymbolParamController.prototype, find, 0)).toThrow(
        new TypeError(
          "@QueryParam('q') cannot decorate parameter 0 of the method SymbolParamController.Symbol(find): actions " +
            'need a string name.',
        ),
      );
    });

    it('rejects a parameter decorator on a parameter of the constructor', () => {
      expect(() => {
        class ConstructorController {
          readonly id: string;

          // @ts-expect-error -- the types of a parameter decorator refuse a parameter of the constructor under strict
          // settings; this checks the error it throws where they are not checked.
          constructor(@Param('id') id: string) {
            this.id = id;
          }
        }
        return ConstructorController;
      }).toThrow(
        new TypeError(
          "@Param('id') cannot decorate parameter 0 of the constructor of ConstructorController: it gives values " +
            'to the parameters of actions.',
        ),
      );
    });

    it('rejects a parameter decorator on a parameter of a static method', () => {
      expect(() => {
        class StaticParamController {
          static find(@QueryParam('q') q: string): string {
            return q;
          }
        }
        return StaticParamController;
      }).toThrow(
        new TypeError(
          "@QueryParam('q') cannot decorate parameter 0 of the static method StaticParamController.find: actions " +
            'are instance methods.',
        ),
      );
    });
  });

  describe('priorities', () => {
    // Any of these would leave the interceptors of an action in no certain order.
    it.each([NaN, Infinity, 'first', null])('rejects %p for an interceptor, before it records anything', priority => {
      class RankedController {}
      const options = { priority: priority as number };

      expect(() => Interceptor(options)(RankedController)).toThrow(
        new TypeError(`@Interceptor() needs a finite number as its priority, not ${String(priority)}.`),
      );
      expect(() => UseInterceptor(() => undefined, options)(RankedController)).toThrow(
        new TypeError(`@UseInterceptor() needs a finite number as its priority, not ${String(priority)}.`),
      );
      expect(getMetadataArgsStorage().interceptors).toHaveLength(0);
      expect(getMetadataArgsStorage().useInterceptors).toHaveLength(0);
    });
  });

  describe('values that are neither a class nor a function', () => {
    it.each([
      ['options', { priority: 1 }, 'an object'],
      ['what an import cycle leaves of a class', undefined, 'undefined'],
    ])('are rejected among the middlewares and the interceptors, for %s', (_kind, value, given) => {
      class AttachedController {}
      const attached = value as unknown as () => void;

      for (const [name, role, decorator] of [
        ['@UseBefore()', 'middleware', UseBefore(attached)],
        ['@UseAfter()', 'middleware', UseAfter(attached)],
        ['@UseInterceptor()', 'interceptor', UseInterceptor(attached, () => undefined)],
      ] as const) {
        expect(() => decorator(AttachedController)).toThrow(
          new TypeError(`${name} takes ${role} classes and functions, not ${given}.`),
        );
      }
      // The wrong value is named, wherever it is in the list.
      expect(() => UseBefore(() => undefined, attached)(AttachedController)).toThrow(
        new TypeError(`@UseBefore() takes middleware classes and functions, not ${given}.`),
      );
      expect(getMetadataArgsStorage().uses).toHaveLength(0);
      expect(getMetadataArgsStorage().useInterceptors).toHaveLength(0);
    });
  });

  describe('decorators in the wrong place', () => {
    class Target {
      method(): void {}
    }

    it('rejects a controller decorator on a method', () => {
      expect(() => apply(JsonController(), Target.prototype, 'method', methodDescriptor)).toThrow(
        new TypeError('@JsonController() decorates classes, not the method Target.method.'),
      );
      expect(() => apply(RoutePrefix('/admin'), Target.prototype, 'method', methodDescriptor)).toThrow(
        new TypeError('@RoutePrefix() decorates classes, not the method Target.method.'),
      );
    });

    it('rejects a controller decorator on a static member and on a parameter of the constructor', () => {
      for (const [key, third, place] of [
        ['method', methodDescriptor, 'the static method Target.method'],
        ['property', undefined, 'the static property Target.property'],
        [undefined, 0, 'parameter 0 of the constructor of Target'],
      ] as const) {
        expect(() => apply(JsonController(), Target, key, third)).toThrow(
          new TypeError(`@JsonController() decorates classes, not ${place}.`),
        );
      }
      expect(getMetadataArgsStorage().controllers).toHaveLength(0);
    });

    it('rejects a second prefix on a class, whose first one it keeps', () => {
      const [Anonymous] = [class {}];
      for (const [cls, name] of [
        [Target, 'Target'],
        [Anonymous, 'an anonymous class'],
      ] as const) {
        RoutePrefix('/admin')(cls);
        expect(() => RoutePrefix('/api')(cls)).toThrow(
          new TypeError(
            `@RoutePrefix() decorates ${name} twice: give it one prefix, with the whole path, such as '/api/admin'.`,
          ),
        );
        expect(getMetadataArgsStorage().filterRoutePrefixesWithTarget(cls)).toEqual([
          { target: cls, prefix: '/admin' },
        ]);
      }
    });

    it('rejects a route decorator on a class or a property', () => {
      expect(() => apply(Get('/'), Target)).toThrow(
        new TypeError('@Get() decorates the methods of controllers, not Target.'),
      );
      expect(() => apply(Get('/'), Target.prototype, 'property', undefined)).toThrow(
        new TypeError('@Get() decorates the methods of controllers, not the property Target.property.'),
      );
    });

    it('names a class without a name as an anonymous class', () => {
      const [Anonymous] = [class {}];
      expect(() => apply(Get('/'), Anonymous)).toThrow(
        new TypeError('@Get() decorates the methods of controllers, not an anonymous class.'),
      );
    });

    it('rejects a class-or-method decorator on a property', () => {
      expect(() =>
        apply(
          UseBefore(() => undefined),
          Target.prototype,
          'property',
          undefined,
        ),
      ).toThrow(
        new TypeError('@UseBefore() decorates controllers and their methods, not the property Target.property.'),
      );
    });

    it('rejects a class-or-method decorator on a static property, and on a parameter of the constructor', () => {
      // Both get the class itself, as a decorator of the class does.
      expect(() => apply(Authorized(), Target, 'property', undefined)).toThrow(
        new TypeError(
          '@Authorized() decorates controllers and their methods, not the static property Target.property.',
        ),
      );
      expect(() => apply(Authorized(), Target, undefined, 0)).toThrow(
        /^@Authorized\(\) decorates controllers and their methods, not /,
      );
    });

    it('rejects parameter decorators on a method, including custom ones', () => {
      expect(() => apply(Body(), Target.prototype, 'method', methodDescriptor)).toThrow(
        new TypeError('@Body() decorates the parameters of actions, not the method Target.method.'),
      );
      const custom = createParamDecorator({ value: () => 1 });
      expect(() => apply(custom, Target)).toThrow(
        new TypeError('A decorator made by createParamDecorator() decorates the parameters of actions, not Target.'),
      );
      expect(getMetadataArgsStorage().params).toHaveLength(0);
    });
  });

  describe('the name of the decorator in its errors', () => {
    class Target {
      method(): void {}
    }

    const CLASSES = 'decorates classes, not the method Target.method.';
    const METHODS = 'decorates the methods of controllers, not Target.';
    const BOTH = 'decorates controllers and their methods, not the property Target.property.';
    const PARAMETERS = 'decorates the parameters of actions, not the method Target.method.';
    const wrongPlaces: Record<string, unknown[]> = {
      [CLASSES]: [Target.prototype, 'method', methodDescriptor],
      [METHODS]: [Target],
      [BOTH]: [Target.prototype, 'property', undefined],
      [PARAMETERS]: [Target.prototype, 'method', methodDescriptor],
    };
    const run = (): undefined => undefined;
    const decorators: [name: string, decorator: unknown, error: string][] = [
      ['@Controller()', library.Controller(), CLASSES],
      ['@JsonController()', library.JsonController(), CLASSES],
      ['@RoutePrefix()', library.RoutePrefix('/api'), CLASSES],
      ['@Middleware()', library.Middleware({ type: 'before' }), CLASSES],
      ['@Interceptor()', library.Interceptor(), CLASSES],
      ['@All()', library.All('/'), METHODS],
      ['@Delete()', library.Delete('/'), METHODS],
      ['@Get()', library.Get('/'), METHODS],
      ['@Head()', library.Head('/'), METHODS],
      ['@Method()', library.Method('options', '/'), METHODS],
      ['@Patch()', library.Patch('/'), METHODS],
      ['@Post()', library.Post('/'), METHODS],
      ['@Put()', library.Put('/'), METHODS],
      ['@ContentType()', library.ContentType('text/csv'), METHODS],
      ['@Header()', library.Header('X-Kept', 'yes'), METHODS],
      ['@HttpCode()', library.HttpCode(201), METHODS],
      ['@Location()', library.Location('/'), METHODS],
      ['@OnNull()', library.OnNull(404), METHODS],
      ['@OnUndefined()', library.OnUndefined(404), METHODS],
      ['@Redirect()', library.Redirect('/'), METHODS],
      ['@Render()', library.Render('page'), METHODS],
      ['@ResponseClassTransformOptions()', library.ResponseClassTransformOptions({}), METHODS],
      ['@Authorized()', library.Authorized(), BOTH],
      ['@UseAfter()', library.UseAfter(run), BOTH],
      ['@UseBefore()', library.UseBefore(run), BOTH],
      ['@UseInterceptor()', library.UseInterceptor(run), BOTH],
      ['@OpenAPI()', openapi.OpenAPI({}), BOTH],
      ['@ResponseSchema()', openapi.ResponseSchema(String), BOTH],
      ['@Body()', library.Body(), PARAMETERS],
      ["@BodyParam('id')", library.BodyParam('id'), PARAMETERS],
      ["@CookieParam('id')", library.CookieParam('id'), PARAMETERS],
      ['@CookieParams()', library.CookieParams(), PARAMETERS],
      ['@Ctx()', library.Ctx(), PARAMETERS],
      ['@CurrentUser()', library.CurrentUser(), PARAMETERS],
      ["@HeaderParam('id')", library.HeaderParam('id'), PARAMETERS],
      ['@HeaderParams()', library.HeaderParams(), PARAMETERS],
      ["@Param('id')", library.Param('id'), PARAMETERS],
      ['@Params()', library.Params(), PARAMETERS],
      ["@QueryParam('id')", library.QueryParam('id'), PARAMETERS],
      ['@QueryParams()', library.QueryParams(), PARAMETERS],
      ['@RawBody()', library.RawBody(), PARAMETERS],
      ['@Req()', library.Req(), PARAMETERS],
      ['@Res()', library.Res(), PARAMETERS],
      ['@Session()', library.Session(), PARAMETERS],
      ["@SessionParam('id')", library.SessionParam('id'), PARAMETERS],
      ['@State()', library.State(), PARAMETERS],
      ["@State('id')", library.State('id'), PARAMETERS],
      ["@UploadedFile('id')", library.UploadedFile('id'), PARAMETERS],
      ["@UploadedFiles('id')", library.UploadedFiles('id'), PARAMETERS],
    ];

    it.each(decorators)('is %s', (name, decorator, error) => {
      expect(() => apply(decorator, ...(wrongPlaces[error] ?? []))).toThrow(new TypeError(`${name} ${error}`));
    });

    it('is there for every decorator of the library', () => {
      const isDecorator = ([name, value]: [string, unknown]): boolean =>
        /^[A-Z]/.test(name) &&
        typeof value === 'function' &&
        !Function.prototype.toString.call(value).startsWith('class');
      const exported = Object.entries({ ...library, ...openapi }).filter(isDecorator);

      expect(new Set(decorators.map(([name]) => name.replace(/^@(\w+).*$/, '$1')))).toEqual(
        new Set(exported.map(([name]) => name)),
      );
    });
  });
});
