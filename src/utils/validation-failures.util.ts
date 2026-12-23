import type { ValidationError } from '@kken94/class-validator';

/**
 * How many failed properties a message lists, before it says how many more there are.
 */
const LISTED_FAILURES = 10;

/**
 * The longest property name a message writes in full. Most names come from the classes, but the whitelist reports the
 * unknown properties under their own names.
 */
const LONGEST_NAME = 64;

/**
 * The constraints that are no rules of a class, whose names would say little: a value that can be no instance, and one
 * that a function of `@Transform()` refuses.
 */
const NO_RULES: ReadonlySet<string> = new Set(['unknownValue', 'transformation']);

/**
 * The failed properties of validation errors, each with the names of its failed constraints, such as
 * 'email (isEmail), address.street (isString)'. The paths are written as in code: `address.street`, `[0].name`. In
 * place of a constraint that is no rule of a class goes its message, when it has one.
 */
function describeFailures(errors: readonly ValidationError[]): string {
  const failures: string[] = [];
  const visit = (error: ValidationError, parentPath: string): void => {
    const path = parentPath + pathSegment(error.property, parentPath === '');
    const constraints = Object.entries(error.constraints ?? {})
      .map(([name, message]) => (NO_RULES.has(name) && message !== '' ? message : name))
      .join(', ');
    if (constraints !== '') failures.push(path === '' ? constraints : `${path} (${constraints})`);
    for (const child of error.children ?? []) visit(child, path);
  };
  for (const error of errors) visit(error, '');
  return listFailures(failures);
}

/**
 * The first failures of a list, then how many more there are.
 */
function listFailures(failures: readonly string[]): string {
  const listed = failures.slice(0, LISTED_FAILURES).join(', ');
  const more = failures.length - LISTED_FAILURES;
  return more > 0 ? `${listed} and ${String(more)} more` : listed;
}

/**
 * A sentence about a failed validation: the subject, then the failed properties when there are any, as
 * 'The body is invalid: email (isEmail)'.
 */
export function describeValidation(subject: string, errors: readonly ValidationError[]): string {
  const failures = describeFailures(errors);
  return failures === '' ? `${subject}.` : `${subject}: ${failures}`;
}

/**
 * A sentence about the issues of a schema: the subject, then the paths of the issues, each once, as
 * 'Request body is invalid: address.city, items[0]'. An issue of the value itself has no path to list.
 */
export function describeIssues(subject: string, paths: readonly (readonly (string | number)[])[]): string {
  const written = paths.map(path =>
    path.reduce<string>((text, key, index) => text + pathSegment(String(key), index === 0), ''),
  );
  const failures = listFailures([...new Set(written.filter(path => path !== ''))]);
  return failures === '' ? `${subject}.` : `${subject}: ${failures}`;
}

/**
 * A property in a path: an index in brackets, an identifier after a dot, and any other name, such as one the request
 * chose, as a JSON string in brackets, whose escapes keep line breaks and other control characters out of the message.
 */
function pathSegment(property: string, first: boolean): string {
  if (property === '') return '';
  // Only what the message shows is read: one long key can be in the path of every error.
  const start = property.slice(0, LONGEST_NAME);
  const name = start === property ? property : `${start}...`;
  if (/^\d+$/.test(start)) return `[${name}]`;
  if (/^[A-Za-z_$][\w$]*$/.test(start)) return first ? name : `.${name}`;
  return `[${JSON.stringify(name)}]`;
}
