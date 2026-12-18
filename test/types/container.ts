// The containers of TypeDI and NestJS, typed as their own declarations type them, are accepted by useContainer.
import type { Request } from 'express';
import { useContainer } from '../../src/index.js';
import type { Action, ClassConstructor, IocContainer } from '../../src/index.js';

// TypeDI 0.10.
type Constructable<T> = new (...args: any[]) => T;
type AbstractConstructable<T> = CallableFunction & { prototype: T };
declare class Token<T> {
  name?: string;
  readonly instanceType?: T;
}
type ServiceIdentifier<T = unknown> =
  Constructable<T> | AbstractConstructable<T> | CallableFunction | Token<T> | string;

declare class Container {
  static get<T>(type: Constructable<T>): T;
  static get<T>(type: AbstractConstructable<T>): T;
  static get<T>(id: string): T;
  static get<T>(id: Token<T>): T;
}

declare class ContainerInstance {
  get<T>(type: Constructable<T>): T;
  get<T>(type: AbstractConstructable<T>): T;
  get<T>(id: string): T;
  get<T>(id: Token<T>): T;
  get<T>(id: ServiceIdentifier<T>): T;
}

useContainer(Container);
useContainer(new ContainerInstance());

// NestJS 12.1: the application context that app.select(AppModule) returns.
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type -- NestJS declares it so.
interface Type<T = any> extends Function {
  new (...args: any[]): T;
}
/* eslint-disable @typescript-eslint/no-unsafe-function-type -- NestJS declares them so. */
interface INestApplicationContext {
  get<TInput = any, TResult = TInput>(typeOrToken: Type<TInput> | Function | string | symbol): TResult;
  get<TInput = any, TResult = TInput>(
    typeOrToken: Type<TInput> | Function | string | symbol,
    options: { strict?: boolean; each?: undefined | false },
  ): TResult;
  get<TInput = any, TResult = TInput>(
    typeOrToken: Type<TInput> | Function | string | symbol,
    options: { strict?: boolean; each: true },
  ): TResult[];
  get<TInput = any, TResult = TInput>(
    typeOrToken: Type<TInput> | Function | string | symbol,
    options?: { strict?: boolean; each?: boolean },
  ): TResult | TResult[];
}
/* eslint-enable @typescript-eslint/no-unsafe-function-type */
declare const app: { select(module: unknown): INestApplicationContext };

useContainer(app.select(class AppModule {}), { fallbackOnErrors: true });

// A container of one's own that scopes the controllers to the request, and back to the instances of the library.
const perRequest: IocContainer = {
  get<T>(cls: new (...args: any[]) => T, action?: Action): T | undefined {
    return action === undefined ? undefined : new cls(action.request);
  },
};
useContainer(perRequest);
useContainer({ get: () => undefined });
useContainer(undefined);

// The request-scoped container of the README: the library creates the classes with no arguments, so a container that
// passes the request says which constructor it expects.
declare const requestScoped: ReadonlySet<unknown>;
export const readmeContainer: IocContainer = {
  get<T>(cls: ClassConstructor<T>, action?: Action): T | undefined {
    if (action === undefined || !requestScoped.has(cls)) return undefined;
    const RequestScoped = cls as new (request: Request) => T;
    return new RequestScoped(action.request as Request);
  },
};
export const uncastContainer: IocContainer = {
  get<T>(cls: ClassConstructor<T>, action?: Action): T | undefined {
    // @ts-expect-error: a class of the library takes no arguments that the library knows of.
    return action === undefined ? undefined : new cls(action.request);
  },
};

// @ts-expect-error: a container has a get method.
useContainer({});
// @ts-expect-error: get receives a class, not a name.
useContainer({ get: (name: string) => name });
// @ts-expect-error: the fallback option of 0.x is gone; the library falls back when the container returns undefined.
useContainer(Container, { fallback: true });
