import type { ClassTransformOptions } from '@kken94/class-transformer';
import type { ActionMetadata } from '../metadata/action-metadata.js';

/**
 * The options of a server that say how class-transformer takes the results of its actions, as its driver has them.
 */
interface ResponseTransformOptions {
  readonly useClassTransformer: boolean;
  readonly instanceToPlainOptions?: ClassTransformOptions;
}

const NO_OPTIONS: ClassTransformOptions = {};

/**
 * The options with which class-transformer turns the results of an action into plain objects: those of its
 * `@ResponseClassTransformOptions()`, else the `instanceToPlainOptions` of the server. Undefined when it leaves them as
 * they are, since the server turns it off, or the action with `transformResponse: false`.
 */
export function responseTransformOf(
  action: ActionMetadata,
  { useClassTransformer, instanceToPlainOptions = NO_OPTIONS }: ResponseTransformOptions,
): ClassTransformOptions | undefined {
  if (!useClassTransformer || action.options.transformResponse === false) return undefined;
  return action.responseClassTransformOptions ?? instanceToPlainOptions;
}
