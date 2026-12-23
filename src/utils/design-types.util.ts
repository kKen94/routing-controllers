import type { AnyClass } from '../interfaces/class-constructor.type.js';

/**
 * The part of the reflect-metadata API that the library reads. The library never imports reflect-metadata: the
 * application loads it, before its controllers, so that the compiled decorators can record the design types.
 */
interface ReflectMetadataApi {
  metadata?: unknown;
  getMetadata?: (metadataKey: string, target: object, propertyKey: string) => unknown;
  getOwnMetadata?: (metadataKey: string, target: object, propertyKey: string) => unknown;
}

const reflect = Reflect as typeof Reflect & ReflectMetadataApi;

/**
 * Whether the compiled decorators can record design types now: the `__metadata` helper that TypeScript emits records
 * them only when `Reflect.metadata` exists at the time the class is defined, and drops them silently otherwise.
 */
export function canRecordDesignTypes(): boolean {
  return typeof reflect.metadata === 'function';
}

/**
 * Whether the design types can be read: reflect-metadata, or another polyfill of its API, is loaded.
 */
export function canReadDesignTypes(): boolean {
  return typeof reflect.getMetadata === 'function' && typeof reflect.getOwnMetadata === 'function';
}

/**
 * The parameter types that TypeScript records for a method with `emitDecoratorMetadata`: undefined without
 * reflect-metadata, and when the compiler recorded none. Only the method's own record counts, so that an override
 * never gets the types of the method it overrides.
 */
export function getDesignParamTypes(prototype: object, method: string): unknown[] | undefined {
  if (!canReadDesignTypes()) return undefined;
  const types = reflect.getOwnMetadata?.('design:paramtypes', prototype, method);
  return Array.isArray(types) ? types : undefined;
}

/**
 * The type that TypeScript records for a decorated property with `emitDecoratorMetadata`, the inherited properties
 * included: undefined without reflect-metadata, and for properties without a decorator.
 */
export function getDesignType(prototype: object, property: string): AnyClass | undefined {
  if (!canReadDesignTypes()) return undefined;
  const type = reflect.getMetadata?.('design:type', prototype, property);
  return typeof type === 'function' ? (type as AnyClass) : undefined;
}

/**
 * Whether a type is a class of the application, rather than one of the JavaScript runtime, such as Object, String,
 * BigInt, Date, Array or Buffer: the runtime classes are never built with class-transformer nor validated.
 */
export function isApplicationClass(type: AnyClass | BigIntConstructor): type is AnyClass {
  return type.name === '' || Reflect.get(globalThis, type.name) !== type;
}
