/**
 * The options of `@UseInterceptor()`, which count for each of the interceptors that it lists.
 */
export interface UseInterceptorOptions {
  /**
   * The place among all the interceptors of an action, those of its controller and the global ones included: the
   * highest priority runs first. By default, that of the `@Interceptor()` of the class, else 0. It is a finite number:
   * anything else is a `TypeError`.
   */
  priority?: number;
}
