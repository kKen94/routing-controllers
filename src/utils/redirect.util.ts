/**
 * A `:name` placeholder of a @Redirect() template. A name starts with a letter, `_` or `$`, so that the port of an
 * absolute URL, as in `http://host:8080/`, is not a placeholder.
 */
const PLACEHOLDER = /:([A-Za-z_$][\w$]*)/g;

/**
 * Fills the `:name` placeholders of a @Redirect() template with the values an action returned. Each value is
 * URL-encoded, so that it stays inside its own path segment or query value: a value cannot add a segment, a query
 * parameter or a host (`//evil.example` becomes `%2F%2Fevil.example`). 0 and '' are values like any other; a missing
 * value is a programming error, reported with the template and the name.
 */
function fillRedirectTemplate(template: string, values: object): string {
  return template.replace(PLACEHOLDER, (_placeholder, name: string) => {
    const value: unknown = Reflect.get(values, name);
    if (value === undefined || value === null) {
      throw new TypeError(`The @Redirect() template '${template}' needs a value for :${name}.`);
    }
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      typeof value === 'bigint'
    ) {
      return encodeURIComponent(value.toString());
    }
    throw new TypeError(
      `The @Redirect() template '${template}' needs a string or a number for :${name}, not ${typeof value}.`,
    );
  });
}

/**
 * Where an action with @Redirect() redirects to: a string that it returned is the whole target, the values of an
 * object that it returned fill the template, and any other result leaves the template as it is.
 */
export function redirectTarget(template: string, result: unknown): string {
  if (typeof result === 'string') return result;
  if (result instanceof Object) return fillRedirectTemplate(template, result);
  return template;
}
