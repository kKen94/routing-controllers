import type { AnyClass } from '../class-constructor.type.js';

/**
 * What `@OpenAPI()` and `@ResponseSchema()` of `@kken94/routing-controllers/openapi` record. The metadata storage
 * keeps it with the other decorators, so that inheritance, the controller lists and `reset()` treat it as they treat
 * them; only the openapi entry reads the value.
 */
export interface OpenApiMetadataArgs {
  /**
   * The class that the decorator decorates, or whose method it decorates.
   */
  target: AnyClass;

  /**
   * The decorated method, or undefined for a decorator on the class.
   */
  method: string | undefined;

  /**
   * The decorator that recorded the entry. Each kind is inherited on its own: the nearest class that has entries of a
   * kind gives all of them.
   */
  type: 'open-api' | 'response-schema';

  /**
   * What the decorator was given.
   */
  value: unknown;
}
