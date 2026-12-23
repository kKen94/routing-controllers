import type { ClassTransformOptions } from '@kken94/class-transformer';
import type { ValidatorOptions } from '@kken94/class-validator';
import { responseClassesOf } from '../driver/response-validator.js';
import type { ActionMetadata } from '../metadata/action-metadata.js';
import type { ControllerMetadata } from '../metadata/controller-metadata.js';
import { nameOf } from '../utils/class-name.util.js';
import { OWN_NAMES } from '../utils/plain-names.util.js';
import { findClassProblems } from './class-checks.js';

/**
 * Finds the classes that the `responseValidation` option would validate the responses of the actions against, and
 * that would fail every response: a class without validation rules while forbidUnknownValues rejects such values, a
 * `@ValidateNested()` property without a class, and what class-transformer would refuse. Each problem names the action
 * whose responses it concerns; a class shared by several actions is reported once, with the first of them.
 *
 * @param validation - The options of the validation, from the `responseValidation` option.
 * @param transformOf - Gives the options with which class-transformer makes what an action sends, if it does.
 */
export function findResponseClassProblems(
  controllers: readonly ControllerMetadata[],
  validation: ValidatorOptions,
  transformOf: (action: ActionMetadata) => ClassTransformOptions | undefined,
): string[] {
  const problems: string[] = [];
  const reported = new Set<string>();
  const noRules = (className: string, role: string | undefined): string =>
    (role === undefined
      ? `${className} has no validation rules, so with forbidUnknownValues every response would fail its validation `
      : `${className}, ${role}, has no validation rules, so with forbidUnknownValues every response ` +
        'with a value for it would fail its validation ') +
    `and get a 500 (unknownValue): add rules to ${className}, or set ` +
    '`responseValidation: { forbidUnknownValues: false }`.';
  for (const controller of controllers) {
    for (const action of controller.actions) {
      const transform = transformOf(action) ?? OWN_NAMES;
      for (const { type } of responseClassesOf(action) ?? []) {
        for (const message of findClassProblems(type, { direction: 'output', transform, validation, noRules })) {
          if (reported.has(message)) continue;
          reported.add(message);
          problems.push(`- ${nameOf(action.target)}.${action.method}, @ResponseSchema(${nameOf(type)}): ${message}`);
        }
      }
    }
  }
  return problems;
}
