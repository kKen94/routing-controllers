import { getMetadataArgsStorage } from '../metadata-builder/metadata-args-storage.js';
import { nameOf } from '../utils/class-name.util.js';
import { getDecoratedClass } from '../utils/decorator.util.js';

/**
 * Puts a path in front of the base route of a controller, or of every controller that extends the decorated class,
 * after the `routePrefix` option of the server. The prefixes of a class and of its ancestors add up, that of the
 * farthest ancestor first, where any other decorator of a class gives way to that of a nearer one. A class takes one
 * prefix.
 *
 * @param prefix The path, such as '/admin', with the slashes of a base route. It may hold route parameters, such as
 * '/tenants/:tenant', in front of the string routes.
 */
export function RoutePrefix(prefix: string): ClassDecorator {
  return (target: unknown, key?: unknown, third?: unknown): void => {
    const decorated = getDecoratedClass('@RoutePrefix()', target, key, third);
    const storage = getMetadataArgsStorage();
    if (storage.filterRoutePrefixesWithTarget(decorated).length > 0) {
      throw new TypeError(
        `@RoutePrefix() decorates ${nameOf(decorated)} twice: give it one prefix, with the whole path, such as ` +
          "'/api/admin'.",
      );
    }
    storage.routePrefixes.push({ target: decorated, prefix });
  };
}
