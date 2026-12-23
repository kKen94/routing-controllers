// The types that the library hands to the application's code, and those of the metadata it builds: the objects of
// the framework are unknown until the code says which framework it expects, and the metadata says which values an
// action has only with their decorator.
import type { NextFunction, Request, Response } from 'express';
import type { Context, Next, Request as KoaRequest, Response as KoaResponse } from 'koa';
import { createExecutor, getMetadataArgsStorage } from '../../src/index.js';
import type {
  Action,
  ActionMetadata,
  CurrentUserChecker,
  InterceptorInterface,
  ParamMetadata,
  RoutingControllersOptions,
  ServerSentEvent,
} from '../../src/index.js';
import { ExpressDriver } from '../../src/express/index.js';

// The checkers read the objects of the framework through a cast to the types of the framework, as the README does.
export const options: RoutingControllersOptions = {
  authorizationChecker: (action: Action) => (action.request as Request).headers.authorization !== undefined,
  currentUserChecker: (action: Action) =>
    Promise.resolve({ id: String((action.request as Request).headers['x-user']) }),
  onLateError: (_error, action) => {
    const { method, path } = action.request as Request;
    return `${method} ${path}`;
  },
};

export const uncastOptions: RoutingControllersOptions = {
  // @ts-expect-error: the request is unknown until the code says which framework it expects.
  authorizationChecker: (action: Action) => action.request.headers.authorization !== undefined,
};

// A checker typed for one framework does not fit: the library hands it the action of either.
export const expressOnlyOptions: RoutingControllersOptions = {
  // @ts-expect-error: the checker receives an Action, whose request may be of either framework.
  authorizationChecker: (action: Action<Request>) => action.request.headers.authorization !== undefined,
};

// The type arguments give the objects of the framework to code that knows them, such as a driver of its own.
declare const expressRequest: Request;
declare const expressResponse: Response;
export const typedExpressAction: Action<Request, Response> = { request: expressRequest, response: expressResponse };
export const authorization: string | undefined = typedExpressAction.request.headers.authorization;
export function handOut(action: Action<Request, Response>): Action {
  return action;
}
declare const koaContext: Context;
export const typedKoaAction: Action<KoaRequest, KoaResponse, Context> = {
  request: koaContext.request,
  response: koaContext.response,
  context: koaContext,
};
export const koaState: unknown = typedKoaAction.context?.state;

// A checker gives the user, or a promise of the user.
export const userChecker: CurrentUserChecker = () => ({ id: '1' });
export const asyncUserChecker: CurrentUserChecker = async () => Promise.resolve(undefined);

// The next function of either framework is the next of an action; it takes an error, or nothing.
declare const request: Request;
declare const response: Response;
declare const expressNext: NextFunction;
declare const context: Context;
declare const koaNext: Next;
export const expressAction: Action = { request, response, next: expressNext };
export const koaAction: Action = { request: context.request, response: context.response, context, next: koaNext };
expressAction.next?.(new Error('passed on to the error middlewares'));
koaAction.next?.();
// @ts-expect-error: next takes an error, or nothing.
expressAction.next?.(new Error('first'), 'second');

// An interceptor may declare the result it expects, as the interceptors of 0.x did.
export class UpperCaseInterceptor implements InterceptorInterface {
  intercept(_action: Action, content: string): string {
    return content.toUpperCase();
  }
}

export class AnyContentInterceptor implements InterceptorInterface {
  intercept(_action: Action, content: any): Promise<unknown> {
    return Promise.resolve(content);
  }
}

// The values that an action has only with their decorator may be missing.
declare const action: ActionMetadata;
export const successCode: number | undefined = action.successHttpCode;
export const redirect: string | undefined = action.redirect;
export const template: string | undefined = action.renderedTemplate;
export const headers: Record<string, string> = action.headers;
// @ts-expect-error: an action without @HttpCode() has no status code of its own.
export const requiredSuccessCode: number = action.successHttpCode;
export const result: unknown = action.callMethod(['1'], expressAction);

// Decorators of the application write to the storage with classes and functions.
class AuditedController {}
getMetadataArgsStorage().uses.push({
  target: AuditedController,
  middleware: (_request: Request, _response: Response, next: NextFunction) => {
    next();
  },
  afterAction: false,
});
getMetadataArgsStorage().responseHandlers.push({
  target: AuditedController,
  method: 'list',
  type: 'header',
  value: 'x-audited',
  secondaryValue: 'yes',
});
// @ts-expect-error: the target of a metadata entry is a class, not any function.
getMetadataArgsStorage().uses.push({ target: () => undefined, middleware: AuditedController, afterAction: true });
// @ts-expect-error: the arrays are those of the metadata that every copy shares, which no storage replaces.
getMetadataArgsStorage().controllers = [];

// createExecutor takes any driver, and no type argument.
declare const driver: ExpressDriver;
createExecutor(driver, { controllers: [AuditedController] });
// @ts-expect-error: the type parameter of 0.x is gone.
createExecutor<ExpressDriver>(driver, { controllers: [AuditedController] });

// The name of a parameter is there only for the decorators that read a named value.
declare const param: ParamMetadata;
export const paramName: string | undefined = param.name;
// @ts-expect-error: a parameter of @Body(), of @QueryParams() or of a custom decorator has no name.
export const requiredParamName: string = param.name;

// The events of an action have the fields of the format, and what the client needs in `data`.
export async function* events(price: { amount: number }): AsyncGenerator<ServerSentEvent> {
  yield { comment: 'open', retry: 5000 };
  yield { event: 'price', id: 7, data: await Promise.resolve(price) };
  yield { id: 'last' };
  // @ts-expect-error: a price is the data of an event, not an event.
  yield price;
  // @ts-expect-error: the time to reconnect is a number of milliseconds.
  yield { retry: '5s' };
}
