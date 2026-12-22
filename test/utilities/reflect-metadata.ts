// What reflect-metadata adds to Reflect.
const REFLECT_METADATA_API = [
  'decorate',
  'metadata',
  'defineMetadata',
  'hasMetadata',
  'hasOwnMetadata',
  'getMetadata',
  'getOwnMetadata',
  'getMetadataKeys',
  'getOwnMetadataKeys',
  'deleteMetadata',
];

/**
 * Removes reflect-metadata from Reflect until the returned function puts it back: the compiled decorators record no
 * types in between, as in a module evaluated before reflect-metadata, and the library can read none.
 */
export function hideReflectMetadata(): () => void {
  const reflect = Reflect as unknown as Record<string, unknown>;
  const saved = Object.fromEntries(REFLECT_METADATA_API.map(name => [name, reflect[name]]));
  for (const name of REFLECT_METADATA_API) delete reflect[name];
  return () => Object.assign(reflect, saved);
}

/**
 * Runs a function as if reflect-metadata were not loaded.
 */
export function withoutReflectMetadata<T>(run: () => T): T {
  const restore = hideReflectMetadata();
  try {
    return run();
  } finally {
    restore();
  }
}

/**
 * Replaces the types that TypeScript recorded for the parameters of a method. Without types it removes the record, as
 * a compiler that emits no decorator metadata leaves the method.
 */
export function recordParamTypes(prototype: object, method: string, types?: unknown[]): void {
  const reflect = Reflect as typeof Reflect & {
    defineMetadata: (key: string, value: unknown, target: object, property: string) => void;
    deleteMetadata: (key: string, target: object, property: string) => boolean;
  };
  if (types === undefined) reflect.deleteMetadata('design:paramtypes', prototype, method);
  else reflect.defineMetadata('design:paramtypes', types, prototype, method);
}
