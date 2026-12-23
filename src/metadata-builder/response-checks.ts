import type { ValidatorOptions } from '@kken94/class-validator';
import { responseClassesOf } from '../driver/response-validator.js';
import type { ControllerMetadata } from '../metadata/controller-metadata.js';
import { nameOf } from '../utils/class-name.util.js';
import { findClassProblems, type NoRulesMessage } from './param-checks.js';

/**
 * Finds the classes that the `responseValidation` option would validate the responses of the actions against, and
 * that would fail every response: a class without validation rules while forbidUnknownValues rejects such values, and
 * a `@ValidateNested()` property without a class. Each problem names the action whose responses it concerns; a class
 * shared by several actions is reported once, with the first of them.
 */
export function findResponseClassProblems(
  controllers: readonly ControllerMetadata[],
  validatorOptions: ValidatorOptions,
): string[] {
  const problems: string[] = [];
  const reported = new Set<string>();
  const noRules: NoRulesMessage = (className, path) =>
    (path === undefined
      ? `${className} has no validation rules, so with forbidUnknownValues every response would fail its validation `
      : `${className}, the class of ${path}, has no validation rules, so with forbidUnknownValues every response ` +
        'with a value for it would fail its validation ') +
    `and get a 500 (unknownValue): add rules to ${className}, or set ` +
    '`responseValidation: { forbidUnknownValues: false }`.';
  for (const controller of controllers) {
    for (const action of controller.actions) {
      for (const { type } of responseClassesOf(action) ?? []) {
        for (const message of findClassProblems(type, validatorOptions, undefined, noRules)) {
          if (reported.has(message)) continue;
          reported.add(message);
          problems.push(`- ${nameOf(action.target)}.${action.method}, @ResponseSchema(${nameOf(type)}): ${message}`);
        }
      }
    }
  }
  return problems;
}
