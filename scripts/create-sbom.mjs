// Writes the CycloneDX SBOM of the package as npm installs it: the package and its production dependencies. The
// release job of CD attaches it to the GitHub release. `npm sbom --omit dev` would also leave out a production
// dependency that a devDependency reaches too, so the full SBOM is filtered on the property npm gives to the packages
// that only development needs. The script fails when a dependency of package.json is missing from the result.
//
//   node scripts/create-sbom.mjs <file>
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const [file] = process.argv.slice(2);
if (file === undefined) throw new Error('Usage: node scripts/create-sbom.mjs <file>');

/**
 * @typedef {{ 'bom-ref': string; name: string; properties?: { name: string; value: string }[] }} Component
 * @typedef {{ ref: string; dependsOn?: string[] }} Dependency
 * @typedef {{ metadata: { component: { name: string } }; components: Component[]; dependencies: Dependency[] }} Sbom
 */

/** @type {{ name: string; dependencies?: Record<string, string> }} */
const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
/** @type {Sbom} */
const sbom = JSON.parse(
  execFileSync('npm', ['sbom', '--sbom-format', 'cyclonedx', '--sbom-type', 'library'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }),
);

const development = new Set(
  sbom.components
    .filter(({ properties }) =>
      properties?.some(({ name, value }) => name === 'cdx:npm:package:development' && value === 'true'),
    )
    .map(component => component['bom-ref']),
);
sbom.components = sbom.components.filter(component => !development.has(component['bom-ref']));
sbom.dependencies = sbom.dependencies
  .filter(({ ref }) => !development.has(ref))
  .map(dependency => ({ ...dependency, dependsOn: dependency.dependsOn?.filter(ref => !development.has(ref)) }));
// npm 11 names the root component after the folder of the checkout.
sbom.metadata.component.name = manifest.name;

const names = new Set(sbom.components.map(({ name }) => name));
const missing = Object.keys(manifest.dependencies ?? {}).filter(name => !names.has(name));
if (missing.length > 0) throw new Error(`The SBOM misses production dependencies: ${missing.join(', ')}.`);

writeFileSync(file, `${JSON.stringify(sbom, null, 2)}\n`);
console.log(`${file}: ${manifest.name} and ${sbom.components.length} production dependencies.`);
