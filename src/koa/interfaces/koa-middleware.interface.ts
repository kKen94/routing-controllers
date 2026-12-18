import type { Context, Next } from 'koa';

/**
 * Used to register middlewares.
 * This signature is used for koa middlewares.
 */
export interface KoaMiddlewareInterface {
  /**
   * Called before controller action is being executed.
   */
  use(context: Context, next: Next): Promise<unknown>;
}
