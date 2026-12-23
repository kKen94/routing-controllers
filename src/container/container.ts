import type { Action } from '../interfaces/action.interface.js';
import type { ClassConstructor } from '../interfaces/class-constructor.type.js';
import { getGlobalSlot } from '../utils/global-slot.util.js';

/**
 * A dependency injection container, such as TypeDI's `Container` or the application context of NestJS. It creates
 * the controllers, middlewares and interceptors, so that they can receive services.
 */
export interface IocContainer {
  /**
   * The instance of a class. `action` is the request being served, for controllers, middlewares and interceptors
   * alike, so that a container can give one instance per request. When the container returns undefined or null, the
   * library creates the instance itself.
   */
  get<T>(cls: ClassConstructor<T>, action?: Action): T | undefined;
}

/**
 * Options of `useContainer`.
 */
export interface UseContainerOptions {
  /**
   * When the container throws instead of returning an instance, the library creates the instance itself instead of
   * failing the request. Some containers throw for the classes they were not given: the application context of NestJS
   * throws for classes that are not providers, and TypeDI throws for classes without `@Service`.
   */
  fallbackOnErrors?: boolean;
}

/**
 * The container state lives on the global object, next to the metadata of the decorators, so that a container set
 * through one copy of the library, such as its ESM or its CommonJS build, is used by the servers of the others. It is
 * plain data, which each copy reads with code of its own: its shape, the same in 1.x and in 2.x, only gains fields.
 */
interface ContainerState {
  container: IocContainer | undefined;
  options: UseContainerOptions;
  /** The instances the library created itself, one per class. */
  readonly instances: Map<ClassConstructor<unknown>, unknown>;
}

const CONTAINER_KEY = Symbol.for('@kken94/routing-controllers.container.v1');

/** Tells a container state, which another copy of the library may have created. */
function isContainerState(value: unknown): value is ContainerState {
  if (typeof value !== 'object' || value === null) return false;
  const container: unknown = Reflect.get(value, 'container');
  const options: unknown = Reflect.get(value, 'options');
  // A container may be a class with a static get, such as the Container of TypeDI.
  return (
    (container === undefined ||
      typeof container === 'function' ||
      (typeof container === 'object' && container !== null)) &&
    typeof options === 'object' &&
    options !== null &&
    Reflect.get(value, 'instances') instanceof Map
  );
}

function getContainerState(): ContainerState {
  return getGlobalSlot(
    CONTAINER_KEY,
    value => (isContainerState(value) ? value : undefined),
    (): ContainerState => ({ container: undefined, options: {}, instances: new Map() }),
  );
}

/**
 * Sets the container that creates the controllers, middlewares and interceptors. `useContainer(undefined)` goes back
 * to the instances the library creates itself.
 */
export function useContainer(container: IocContainer | undefined, options: UseContainerOptions = {}): void {
  const state = getContainerState();
  state.container = container ?? undefined;
  state.options = { ...options };
}

/**
 * The instance of a controller, middleware or interceptor: the container's, else one the library creates and keeps.
 */
export function getFromContainer<T>(cls: ClassConstructor<T>, action?: Action): T {
  const state = getContainerState();
  if (state.container) {
    try {
      const instance = state.container.get(cls, action);
      if (instance !== undefined && instance !== null) return instance;
    } catch (error) {
      if (state.options.fallbackOnErrors !== true) throw error;
    }
  }
  let instance = state.instances.get(cls) as T | undefined;
  if (instance === undefined) {
    instance = new cls();
    state.instances.set(cls, instance);
  }
  return instance;
}
