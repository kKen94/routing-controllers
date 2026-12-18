import type { ActionType } from '../interfaces/action-type.type.js';
import type { HandlerOptions } from '../interfaces/decorator-options/handler-options.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import type { ParamMetadataArgs } from '../interfaces/metadata-args/param-metadata-args.interface.js';
import type { ResponseHandlerMetadataArgs } from '../interfaces/metadata-args/response-handler-metadata-args.interface.js';
import { getMetadataArgsStorage } from '../metadata-builder/metadata-args-storage.js';
import { getDecoratedMethod, getDecoratedParam } from './decorator.util.js';
import { canRecordDesignTypes } from './design-types.util.js';

/**
 * Makes a route decorator, such as `@Get()`: it registers the decorated method as an action.
 */
export function actionDecorator(
  decorator: string,
  type: ActionType,
  route: string | RegExp | undefined,
  options: HandlerOptions | undefined,
): MethodDecorator {
  return (target: unknown, key: unknown, descriptor: unknown): void => {
    const action = getDecoratedMethod(decorator, target, key, descriptor);
    getMetadataArgsStorage().actions.push({ type, ...action, route, options });
  };
}

/**
 * Makes a decorator that sets how an action answers, such as `@HttpCode()`.
 */
export function responseHandlerDecorator(
  decorator: string,
  handler: Omit<ResponseHandlerMetadataArgs, 'target' | 'method'>,
): MethodDecorator {
  return (target: unknown, key: unknown, descriptor: unknown): void => {
    const action = getDecoratedMethod(decorator, target, key, descriptor);
    getMetadataArgsStorage().responseHandlers.push({ ...handler, ...action });
  };
}

/**
 * Makes a parameter decorator, such as `@Body()`: it records the parameter with what it needs to tell, at startup,
 * why its type may be unknown.
 */
export function paramDecorator(
  decorator: string,
  details: Omit<ParamMetadataArgs, 'object' | 'method' | 'index' | 'decorator' | 'polyfillAtDecoration'>,
): ParamDecorator {
  return (target: unknown, key: unknown, index: unknown): void => {
    const param = getDecoratedParam(decorator, target, key, index);
    getMetadataArgsStorage().params.push({
      ...details,
      ...param,
      decorator,
      polyfillAtDecoration: canRecordDesignTypes(),
    });
  };
}
