import type { ParamOptions } from '../interfaces/decorator-options/param-options.interface.js';
import type { ParamDecorator } from '../interfaces/decorator-signatures.interface.js';
import { paramDecorator } from '../utils/metadata-decorators.util.js';

/**
 * Injects the state of the Koa context, `ctx.state`, or one of its properties, to the controller action parameter.
 * Must be applied on a controller action parameter. The state holds what the middlewares of the application put in
 * it, such as the user that an authentication middleware found: as the session, it is not validated unless the
 * `validate` or the `schema` option asks for it.
 */
export function State(objectName?: string, options?: ParamOptions): ParamDecorator {
  return paramDecorator(objectName === undefined ? '@State()' : `@State('${objectName}')`, {
    type: 'state',
    name: objectName,
    // The state holds the values of the application, never strings to parse.
    parse: false,
    required: options?.required ?? true,
    classTransform: options?.transform,
    // A schema validates the value instead of class-validator.
    validate: options?.schema === undefined ? (options?.validate ?? false) : options.validate,
    explicitType: options?.type,
    schema: options?.schema,
  });
}
