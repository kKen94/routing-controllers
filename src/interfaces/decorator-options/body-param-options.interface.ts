import type { ParamOptions } from './param-options.interface.js';

/**
 * The options of `@BodyParam()`: those of the other parameter decorators, and the options of the body parser, as
 * `@Body()` takes them.
 */
export interface BodyParamOptions extends ParamOptions {
  /**
   * The options of the body parser of the action, as the `options` of `@Body()`: express.json(), or express.text() for
   * the actions that are not JSON, on Express; @koa/bodyparser on Koa. They apply over the `bodyParser` option of the
   * server, and the options of the body decorators of an action are merged in the order of its parameters.
   */
  options?: object;
}
