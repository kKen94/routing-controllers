import type { ParamProblem } from '../interfaces/param-problem.interface.js';
import { nameErrorClass } from '../utils/error-class.util.js';
import { isSharedInstance } from '../utils/shared-class.util.js';

/**
 * Thrown when the server starts, before any route is registered, when parameters cannot be handled as declared: their
 * type is unknown, or what validates them is misconfigured. It lists every such parameter with its fix, so that one
 * start shows them all. `routingControllersToSpec()` throws it too, for the parameters whose types are unknown.
 */
export class ParamConfigurationError extends TypeError {
  static {
    nameErrorClass(this, 'ParamConfigurationError');
  }

  /**
   * Also recognizes the errors of the other build of the library, which an application may load too.
   */
  static override [Symbol.hasInstance](value: unknown): boolean {
    return isSharedInstance(this, value);
  }

  /**
   * The parameters and their causes, in the order of the controllers, actions and parameters.
   */
  readonly problems: readonly ParamProblem[];

  constructor(problems: readonly ParamProblem[]) {
    super(
      [
        `${String(problems.length)} ${problems.length === 1 ? 'parameter' : 'parameters'} of the controllers cannot be handled:`,
        ...problems.map(problem => {
          const declaredIn = problem.declaredIn === undefined ? '' : `, declared in ${problem.declaredIn}`;
          return (
            `- ${problem.className}.${problem.method}, parameter ${String(problem.index)} (${problem.decorator})` +
            `${declaredIn}: ${problem.message}`
          );
        }),
      ].join('\n'),
    );
    this.problems = problems;
  }
}
