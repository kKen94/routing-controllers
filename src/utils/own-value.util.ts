/**
 * The value of a name in an object of the request, such as its body, its query, its headers or its session: only an
 * own key of the object. A name that the prototype of the object answers, such as `constructor`, `toString` or a method
 * of the session, has no value, as a name that the request does not have; so does any name of a value that is not an
 * object, such as a text body. A parameter without a name, which JavaScript can declare with a decorator that takes
 * one, such as `QueryParam()`, reads no value either, rather than the value of an `undefined` key.
 */
export function ownValue(source: unknown, name: string | undefined): unknown {
  if (name === undefined || typeof source !== 'object' || source === null || !Object.hasOwn(source, name)) {
    return undefined;
  }
  return (source as Record<string, unknown>)[name];
}
