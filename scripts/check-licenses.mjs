// Checks the licenses of the production dependency tree, the packages that npm installs together with this one,
// against the licenses the project accepts. A package whose license is missing, unknown or not accepted fails the
// check, and so does an SPDX expression that is not satisfied by accepted licenses alone.
import { execFileSync } from 'node:child_process';

const ACCEPTED = new Set(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD']);

/**
 * Tells whether an SPDX license expression is satisfied by accepted licenses: `OR` needs one of its sides, `AND`
 * both. A `WITH` exception, a `LicenseRef-` and a license with `+` are not accepted.
 *
 * @param {string} expression - The expression, such as `MIT` or `(MIT OR Apache-2.0)`.
 * @returns {boolean} Whether the package may be used under accepted licenses.
 */
function isAccepted(expression) {
  const tokens = expression.match(/[()]|[^\s()]+/g) ?? [];
  let position = 0;
  /** @returns {boolean} */
  const primary = () => {
    const token = tokens[position++];
    if (token === '(') {
      const value = disjunction();
      if (tokens[position++] !== ')') throw new SyntaxError(`unbalanced parentheses in ${expression}`);
      return value;
    }
    if (tokens[position] === 'WITH') {
      position += 2;
      return false;
    }
    return token !== undefined && ACCEPTED.has(token);
  };
  /** @returns {boolean} */
  const conjunction = () => {
    let value = primary();
    while (tokens[position] === 'AND') {
      position++;
      value = primary() && value;
    }
    return value;
  };
  /** @returns {boolean} */
  const disjunction = () => {
    let value = conjunction();
    while (tokens[position] === 'OR') {
      position++;
      value = conjunction() || value;
    }
    return value;
  };
  const value = disjunction();
  if (position !== tokens.length) throw new SyntaxError(`unexpected ${tokens[position]} in ${expression}`);
  return value;
}

/**
 * The license of a package, from its package.json: an SPDX expression, or the `type` of the older object forms.
 *
 * @param {{ license?: unknown; licenses?: unknown }} manifest - The package.json of the package.
 * @returns {string | undefined} The expression, or undefined when the package declares none.
 */
function licenseOf({ license, licenses }) {
  if (typeof license === 'string') return license;
  /** @param {unknown} entry */
  const type = entry => (typeof entry === 'object' && entry !== null && 'type' in entry ? String(entry.type) : '');
  if (license !== undefined) return type(license) || undefined;
  if (Array.isArray(licenses) && licenses.length > 0) return `(${licenses.map(type).join(' OR ')})`;
  return undefined;
}

// `.prod` selects what `npm ci --omit=dev` installs. `:not(.dev)` would also leave out a production dependency that a
// devDependency reaches too: npm gives the `.dev` class to every package with a dev edge in its chain.
/** @type {{ name: string; version: string; location: string; license?: unknown; licenses?: unknown }[]} */
const packages = JSON.parse(execFileSync('npm', ['query', '.prod'], { encoding: 'utf8' }));
const dependencies = packages.filter(({ location }) => location !== '');
const refused = dependencies.flatMap(manifest => {
  const license = licenseOf(manifest);
  return license !== undefined && isAccepted(license)
    ? []
    : [`${manifest.name}@${manifest.version} (${manifest.location}): ${license ?? 'no license'}`];
});
if (refused.length > 0) {
  console.error(`These production dependencies have licenses outside ${[...ACCEPTED].join(', ')}:`);
  console.error(refused.join('\n'));
  process.exit(1);
}
console.log(
  dependencies.length === 0
    ? 'The package has no production dependencies.'
    : `Every production dependency has an accepted license: ${dependencies.map(({ name }) => name).join(', ')}.`,
);
