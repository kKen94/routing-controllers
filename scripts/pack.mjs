// Packs the package as its release publishes it: CD publishes the tarball that this script writes, and the package
// checks (check-builds.mjs) and the project of the clean install in CI (create-consumer.mjs) pack theirs with it too,
// so that what they check is what is published. Run it after `npm run build`:
//
//   node scripts/pack.mjs <folder>
//
// It writes the tarball into the folder and prints its file name. The manifest in the tarball has none of the scripts
// that npm runs when it installs a package. The `prepare` script of package.json installs the git hooks of the
// contributors, and an npm with allowScripts warns everyone who installs a package with such scripts, unless their
// allowScripts covers them: for `prepare`, when the package comes from a file, a URL or git, such as the tarball of a
// GitHub release.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The lifecycle scripts that npm runs when it installs a package, which the packed manifest leaves out. */
export const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepare'];

/** @typedef {{ filename: string; size: number; files: { path: string; size: number; mode: number }[] }} Pack */

const root = fileURLToPath(new URL('..', import.meta.url));
// Under `npm publish --dry-run`, npm passes its dry-run setting to the scripts it runs as npm_config_dry_run, and npm
// pack would then write no tarball: the commands of npm below run without it.
const env = { ...process.env, npm_config_dry_run: 'false' };

/**
 * Reads the manifest of a package.
 *
 * @param {string} folder - The folder of the package.
 * @returns {{ name: string; scripts?: Record<string, string>; dependencies?: Record<string, string> }} Its
 *   package.json.
 */
function manifestOf(folder) {
  return JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
}

/**
 * Runs `npm pack` on a package.
 *
 * @param {string} folder - The folder of the package.
 * @param {string[]} args - The options that follow `npm pack --json --ignore-scripts`.
 * @returns {Pack} What npm reports of the tarball.
 */
function npmPack(folder, args) {
  /** @type {[Pack]} */
  const [report] = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--ignore-scripts', ...args], { cwd: folder, encoding: 'utf8', env }),
  );
  return report;
}

/**
 * The files of a tarball but its manifest, one per line, with their sizes and modes.
 *
 * @param {Pack} report - What npm reports of the tarball.
 * @returns {string} The list.
 */
function contents({ files }) {
  return files
    .filter(file => file.path !== 'package.json')
    .map(file => `${file.path} ${file.size} ${file.mode.toString(8)}`)
    .sort()
    .join('\n');
}

/**
 * Packs the package into a folder. npm packs a copy of the files that it would pack from the repository, whose manifest
 * lacks the install scripts, and the copy must give the same files.
 *
 * @param {string} destination - The folder of the tarball, which must exist.
 * @returns {Pack} What npm reports of the tarball.
 */
export function pack(destination) {
  const listed = npmPack(root, ['--dry-run']);
  const manifest = manifestOf(root);
  for (const script of INSTALL_SCRIPTS) delete manifest.scripts?.[script];
  const copy = mkdtempSync(join(tmpdir(), 'pack-'));
  try {
    for (const { path } of listed.files) {
      mkdirSync(dirname(join(copy, path)), { recursive: true });
      copyFileSync(join(root, path), join(copy, path));
    }
    // JSON.stringify writes package.json as Prettier formats it.
    writeFileSync(join(copy, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    const packed = npmPack(copy, ['--pack-destination', resolve(destination)]);
    if (contents(packed) !== contents(listed)) {
      throw new Error(`npm packs other files from the copy than from the repository:\n${contents(packed)}`);
    }
    return packed;
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

/**
 * Installs a tarball of the package in a new project, as an application does, and returns the manifest that npm
 * installed. With an npm that has allowScripts, the install runs under `--strict-allow-scripts`: where users would
 * get a warning about install scripts that their allowScripts does not cover, it fails before any script runs. An
 * older npm installs with `--ignore-scripts`. The dependencies of the package are stand-ins without scripts, so that
 * the check is about the package itself and needs no registry, and the peer dependencies, which the application
 * chooses, stay out.
 *
 * @param {string} tarball - The path of the tarball.
 * @returns {{ manifest: { scripts?: Record<string, string> }; allowScripts: boolean }} The installed manifest, and
 *   whether npm checked the install scripts against allowScripts.
 */
export function installTarball(tarball) {
  const { name, dependencies = {} } = manifestOf(root);
  const project = mkdtempSync(join(tmpdir(), 'consumer-'));
  try {
    /** @type {Record<string, string>} */
    const overrides = {};
    for (const dependency of Object.keys(dependencies)) {
      const stub = join(project, 'stubs', dependency);
      mkdirSync(stub, { recursive: true });
      writeFileSync(join(stub, 'package.json'), `${JSON.stringify({ name: dependency, version: '0.0.0' })}\n`);
      overrides[dependency] = `file:./stubs/${dependency}`;
    }
    const consumer = {
      name: 'consumer',
      private: true,
      dependencies: { [name]: `file:${resolve(tarball)}` },
      overrides,
    };
    writeFileSync(join(project, 'package.json'), `${JSON.stringify(consumer, null, 2)}\n`);
    /** @param {string[]} args - The command of npm and its options. */
    const npm = args => execFileSync('npm', args, { cwd: project, encoding: 'utf8', env });
    // An npm without allowScripts does not know the setting, and prints `undefined`.
    const allowScripts = npm(['config', 'get', 'strict-allow-scripts']).trim() !== 'undefined';
    const scripts = allowScripts ? ['--strict-allow-scripts', '--ignore-scripts=false'] : ['--ignore-scripts'];
    npm(['install', ...scripts, '--legacy-peer-deps', '--offline', '--no-audit', '--no-fund']);
    return { manifest: manifestOf(join(project, 'node_modules', name)), allowScripts };
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [destination] = process.argv.slice(2);
  if (destination === undefined) throw new Error('Usage: node scripts/pack.mjs <folder>');
  console.log(pack(destination).filename);
}
