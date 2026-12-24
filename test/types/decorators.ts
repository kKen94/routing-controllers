// The types of the decorators, with legacy decorators and the strict settings of the library: each decorator compiles
// where it works, and a decorator in the wrong place fails to compile.
import {
  All,
  Authorized,
  Body,
  BodyParam,
  ContentType,
  Controller,
  CookieParam,
  CookieParams,
  createParamDecorator,
  Ctx,
  CurrentUser,
  Delete,
  Get,
  Head,
  Header,
  HeaderParam,
  HeaderParams,
  HttpCode,
  Interceptor,
  JsonController,
  Location,
  Method,
  Middleware,
  NotFoundError,
  OnNull,
  OnUndefined,
  Param,
  Params,
  Patch,
  Post,
  Put,
  QueryParam,
  QueryParams,
  RawBody,
  Redirect,
  Render,
  Req,
  Res,
  ResponseClassTransformOptions,
  RoutePrefix,
  Session,
  SessionParam,
  State,
  UploadedFile,
  UploadedFiles,
  UseAfter,
  UseBefore,
  UseInterceptor,
} from '../../src/index.js';
import type { Action, InterceptorInterface, RoutingControllersOptions } from '../../src/index.js';
import type { ExpressMiddlewareInterface } from '../../src/express/index.js';

class Filter {
  keyword = '';
}

// Its instances come from Money.of().
class Money {
  readonly cents: number;

  private constructor(cents: number) {
    this.cents = cents;
  }

  static of(cents: number): Money {
    return new Money(cents);
  }
}

@Middleware({ type: 'before', priority: 1 })
class LogMiddleware implements ExpressMiddlewareInterface {
  use(request: unknown, response: unknown, next: (error?: unknown) => unknown): void {
    next();
  }
}

@Interceptor({ priority: 1 })
class WrapInterceptor implements InterceptorInterface {
  intercept(action: Action, result: unknown): unknown {
    return { result };
  }
}

const tenant = createParamDecorator({
  required: true,
  value: (action: Action) => (action.request as { headers: Record<string, string | undefined> }).headers.tenant,
});

const tag = createParamDecorator({
  body: true,
  value: async (action, body) => Promise.resolve([action.request, (body as { tag?: string }).tag]),
});

createParamDecorator({
  body: true,
  // @ts-expect-error: the parsed body is unknown.
  value: (_action, body) => body.tag,
});

// The parameters of an inline interceptor have their types, with and without options.
@UseInterceptor((action, result) => [action.request, result])
@UseInterceptor(WrapInterceptor, (action, result) => [action.request, result], { priority: -1 })
// @ts-expect-error: the result of an action is unknown.
@UseInterceptor((action, result) => [action.request, result.data], { priority: 1 })
export class InterceptedController {}

// The prefix of the controllers that extend a class goes on an abstract class too.
@RoutePrefix('/admin')
export abstract class AdminController {}

// A class whose constructor is private or protected is a class like any other: that of a parameter, and a controller,
// whose container makes the instance.
@Authorized()
@UseBefore(LogMiddleware)
@JsonController('/payments')
export class PaymentsController {
  protected constructor() {}

  @Post('/')
  pay(@Body({ type: Money }) amount: Money, @QueryParam('tip', { type: Money }) tip: Money): Money {
    return Money.of(amount.cents + tip.cents);
  }
}

export const withPayments: RoutingControllersOptions = { controllers: [PaymentsController] };

// Every decorator where it belongs.
@RoutePrefix('/tenants/:tenant')
@Controller('/plain')
@JsonController('/users', { transformResponse: false })
@Authorized()
@Authorized('admin')
@Authorized(['admin', 'editor'] as const)
@UseBefore(LogMiddleware, (request: unknown, response: unknown, next: () => void) => next())
@UseAfter(LogMiddleware)
@UseInterceptor(WrapInterceptor, (action: Action, result: unknown) => result)
export class UserController {
  @Get('/:id', { transformResponse: true })
  @Post(/^\/users$/)
  @Put()
  @Patch('/patch')
  @Delete('/delete')
  @Head('/head')
  @All('/all', { transformRequest: false })
  @Method('get', '/method')
  @HttpCode(201)
  @OnNull(404)
  @OnUndefined(NotFoundError)
  @Header('Cache-Control', 'no-store')
  @ContentType('application/json')
  @Location('/users/1')
  @Redirect('/users/:id')
  @Render('user')
  @ResponseClassTransformOptions({ excludePrefixes: ['_'] })
  @Authorized('admin')
  @UseBefore(LogMiddleware)
  @UseAfter((request: unknown, response: unknown, next: () => void) => next())
  @UseInterceptor(WrapInterceptor)
  one(
    @Param('id') id: number,
    @QueryParam('limit', { type: Number, required: true }) limit: number | undefined,
    @QueryParam('after', { type: BigInt }) after: bigint | undefined,
    @QueryParams({ type: Filter, validate: false }) filter: Filter,
    @Body({ type: Filter, isArray: true, required: true }) body: Filter[],
    @BodyParam('name', { parse: true, options: { limit: '1kb' } }) name: string,
    @HeaderParam('x-id', { type: String }) header: string,
    @HeaderParams({ required: true }) headers: Record<string, string>,
    @CookieParam('c') cookie: string,
    @CookieParams() cookies: Record<string, string>,
    @Params({ type: Filter }) params: Filter,
    @Session({ required: false }) session: unknown,
    @SessionParam('user', { type: Filter }) user: Filter,
    @State('user') state: unknown,
    @State(undefined, { validate: true, transform: { excludePrefixes: ['_'] } }) wholeState: unknown,
    @Req() request: unknown,
    @Res() response: unknown,
    @Ctx() context: unknown,
    @CurrentUser({ required: true }) currentUser: unknown,
    @UploadedFile('file', { required: true }) file: unknown,
    @UploadedFiles('files') files: unknown[],
    @RawBody({ required: true, options: { limit: '1mb' } }) raw: Buffer,
    @tenant tenantId: string,
    @tag bodyTag: string,
  ): unknown {
    return [
      id,
      limit,
      filter,
      body,
      name,
      header,
      headers,
      cookie,
      cookies,
      params,
      session,
      user,
      state,
      request,
    ].concat([wholeState, response, context, currentUser, file, files, raw, tenantId, bodyTag]);
  }
}

// A route, response or parameter decorator on a class.
// @ts-expect-error: a route decorator goes on a method.
@Get('/x')
export class RouteOnClass {}

// @ts-expect-error: a response decorator goes on a method.
@HttpCode(201)
export class HttpCodeOnClass {}

// @ts-expect-error: a parameter decorator goes on a parameter.
@QueryParam('q')
export class ParamOnClass {}

// @ts-expect-error: a prefix is a path.
@RoutePrefix(/^\/admin/)
export class RegExpPrefix {}

export class Misplaced {
  // @ts-expect-error: a controller decorator goes on a class.
  @JsonController()
  controllerOnMethod(): void {}

  // @ts-expect-error: a prefix goes on a class.
  @RoutePrefix('/admin')
  prefixOnMethod(): void {}

  // @ts-expect-error: a parameter decorator goes on a parameter.
  @Body()
  bodyOnMethod(): void {}

  // @ts-expect-error: a route decorator goes on a method, not on a property.
  @Get('/property')
  routeOnProperty = 1;

  // @ts-expect-error: a parameter decorator goes on a parameter, not on a property.
  @QueryParam('q')
  paramOnProperty = '';

  // @ts-expect-error: a class or method decorator does not go on a property.
  @UseBefore(LogMiddleware)
  middlewareOnProperty = 1;

  constructor(
    // @ts-expect-error: the parameters of a constructor are not those of an action.
    @Param('id') id: string,
  ) {
    void id;
  }

  // @ts-expect-error: a route decorator goes on the method, not on a parameter.
  routeOnParameter(@Get('/p') value: string): string {
    return value;
  }

  // @ts-expect-error: a custom parameter decorator goes on a parameter.
  @tenant
  customOnMethod(): void {}
}

// Options without an effect: a whole object is neither a list nor a JSON text, and a string that the server stored is
// never parsed.
export class UselessOptions {
  @Get('/useless')
  useless(
    // @ts-expect-error: the query is one object.
    @QueryParams({ isArray: true }) query: unknown,
    // @ts-expect-error: the parameters of the route are one object.
    @Params({ isArray: true }) params: unknown,
    // @ts-expect-error: the headers are one object.
    @HeaderParams({ isArray: true }) headers: unknown,
    // @ts-expect-error: the cookies are one object.
    @CookieParams({ isArray: true }) cookies: unknown,
    // @ts-expect-error: the query is an object, not a string of JSON.
    @QueryParams({ parse: true }) parsedQuery: unknown,
    // @ts-expect-error: the session is one object.
    @Session({ isArray: true }) session: unknown,
    // @ts-expect-error: the session is never parsed.
    @Session({ parse: true }) wholeSession: unknown,
    // @ts-expect-error: a value of the session is never parsed.
    @SessionParam('cart', { parse: true }) cart: unknown,
    // @ts-expect-error: a value of the state is never parsed.
    @State('user', { parse: true }) user: unknown,
  ): unknown[] {
    return [query, params, headers, cookies, parsedQuery, session, wholeSession, cart, user];
  }
}

// Wrong arguments.
export class WrongArguments {
  // @ts-expect-error: roles are strings; the RoleChecker classes of 0.x are gone.
  @Authorized(Filter)
  roleChecker(): void {}

  // @ts-expect-error: roles are strings.
  @Authorized({ not: 'a role' })
  objectRole(): void {}

  // @ts-expect-error: a middleware is a class or a function.
  @UseBefore(42)
  numberMiddleware(): void {}

  // @ts-expect-error: an interceptor is a class or a function.
  @UseInterceptor('interceptor')
  stringInterceptor(): void {}

  // @ts-expect-error: the options come after the interceptors.
  @UseInterceptor({ priority: 1 }, WrapInterceptor)
  optionsFirst(): void {}

  // @ts-expect-error: a priority is a number.
  @UseInterceptor(WrapInterceptor, { priority: 'first' })
  stringPriority(): void {}

  // @ts-expect-error: the middlewares of an action take no priority.
  @UseBefore(LogMiddleware, { priority: 1 })
  rankedMiddleware(): void {}

  @Get('/type')
  typeOption(
    // @ts-expect-error: the type of a parameter is a class, not its name.
    @Body({ type: 'Filter' }) body: Filter,
  ): Filter {
    return body;
  }

  @Post('/raw')
  rawOptions(
    // @ts-expect-error: the bytes of the body are neither converted nor validated.
    @RawBody({ type: String }) raw: string,
  ): string {
    return raw;
  }

  // @ts-expect-error: OnUndefined takes a status code or an error class.
  @OnUndefined('404')
  stringStatus(): void {}
}
