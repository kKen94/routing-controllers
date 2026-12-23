// The oldest version that each peer dependency of package.json supports, read from its range: CI installs these
// versions in the repository, to run the checks and the tests in its peer-floors job. Run directly, it prints them one
// per line, as `<name>@<version>`:
//
//   node scripts/peer-floors.mjs
//
// class-validator has the same script, for ranges of one major version. Here, create-consumer.mjs installs the peer
// dependencies with the other packages that the examples of the documents import, and their types, all at the versions of
// devDependencies, which the tests use too.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The one form of range whose oldest version is plain to read: a caret and a full version for each major version, the
// oldest first, such as ^1.13.0 or ^1.13.0 || ^2.0.0.
const CARET_RANGE = /^\^(\d+\.\d+\.\d+)(?: \|\| \^\d+\.\d+\.\d+)*$/;

/**
 * The oldest version of each peer dependency of the package.
 *
 * @returns {Record<string, string>} The version, by name of the peer dependency.
 * @throws {Error} When a range has another form than `^<major>.<minor>.<patch>`, or several of them with ` || `
 * between them, whose oldest version would be a guess.
 */
export function peerFloors() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  /** @type {{ peerDependencies?: Record<string, string> }} */
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  return Object.fromEntries(
    Object.entries(manifest.peerDependencies ?? {}).map(([name, range]) => {
      const [, version] = CARET_RANGE.exec(range) ?? [];
      if (version === undefined) {
        throw new Error(`The peer dependency ${name}@${range} needs a range such as ^1.2.3, whose floor is 1.2.3.`);
      }
      return [name, version];
    }),
  );
}

if (import.meta.main) {
  for (const [name, version] of Object.entries(peerFloors())) console.log(`${name}@${version}`);
}
