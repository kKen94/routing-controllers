/**
 * The value that every copy of this major version loaded in one process, such as its ESM and its CommonJS build,
 * shares under a registered symbol of the global object. `read` checks the value found there by its shape, never with
 * `instanceof` of a class of this library, since each copy has classes of its own, and returns it, or undefined when
 * it cannot use it. Without a value, the one `create` makes is stored. A value that `read` refuses throws a
 * `TypeError`: replacing it would split the state between the copies.
 *
 * @param key - The registered symbol, such as `Symbol.for('@kken94/routing-controllers.metadata-args-storage.v2')`.
 * @param read - Returns the value found under the key in a shape this copy can use, or undefined.
 * @param create - Makes the value when the global object has none.
 * @returns The value under the key.
 */
export function getGlobalSlot<T>(key: symbol, read: (value: unknown) => T | undefined, create: () => T): T {
  const found: unknown = Reflect.get(globalThis, key);
  if (found !== undefined) {
    const value = read(found);
    if (value === undefined) {
      throw new TypeError(
        `The global object holds a value under ${String(key)} that this copy of routing-controllers cannot read: ` +
          'load copies of one major version only.',
      );
    }
    return value;
  }
  const value = create();
  Reflect.set(globalThis, key, value);
  return value;
}
