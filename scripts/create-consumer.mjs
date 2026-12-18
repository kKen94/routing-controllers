// Writes a project that installs the packed package as an application does, for the checks of CI that need one: the
// type check of the README examples and of every entry with each supported version of TypeScript, and the smoke tests
// that import and require every entry, and create a server with each driver, on the oldest supported Node.js, on Bun
// and on Deno. Run it after `npm run build`:
//
//   node scripts/create-consumer.mjs <folder>
//
// Then, in the folder: `npx --no -- tsc -p tsconfig.experimental.json`, `node smoke.mjs` and `node smoke.cjs`.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { pack } from './pack.mjs';
import { COMPILER_OPTIONS, MODULES, PRELUDE, readExamples } from './readme-examples.mjs';

const [target] = process.argv.slice(2);
if (target === undefined) throw new Error('Usage: node scripts/create-consumer.mjs <folder>');
const folder = resolve(target);
const root = fileURLToPath(new URL('..', import.meta.url));
/**
 * @type {{
 *   name: string;
 *   exports: Record<string, unknown>;
 *   peerDependencies: Record<string, string>;
 *   devDependencies: Record<string, string>;
 * }}
 */
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const entries = Object.keys(manifest.exports)
  .filter(entry => entry !== './package.json')
  .map(entry => manifest.name + entry.slice(1));
const examples = readExamples(join(root, 'README.md'));

/**
 * The package of a module specifier, such as `@koa/cors` for `@koa/cors` and `express` for `express`, or undefined for
 * a relative path and a module of Node.js.
 *
 * @param {string} specifier - The specifier of an import.
 * @returns {string | undefined} The name of the package.
 */
function packageOf(specifier) {
  if (specifier.startsWith('.') || specifier.startsWith('node:')) return undefined;
  return specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');
}

// The application installs the peer dependencies, the packages that the README examples import, and their types, at
// the versions of devDependencies, which the tests use too.
const imported = [...examples.map(({ code }) => code), ...Object.values(MODULES)].flatMap(code =>
  ts.preProcessFile(code, true, true).importedFiles.flatMap(({ fileName }) => packageOf(fileName) ?? []),
);
const packages = new Set([...Object.keys(manifest.peerDependencies), ...imported]);
packages.delete(manifest.name);
const typePackages = [...packages, ...Object.values(COMPILER_OPTIONS).flatMap(({ types }) => types)]
  // The types of `@koa/cors` are in `@types/koa__cors`.
  .map(name => `@types/${name.replace(/^@(.+)\//, '$1__')}`)
  .filter(name => name in manifest.devDependencies);
/** @type {Record<string, string>} */
const dependencies = {};
for (const name of [...new Set([...packages, ...typePackages])].sort()) {
  const version = manifest.devDependencies[name];
  if (version === undefined) throw new Error(`The project needs ${name}, which devDependencies lack.`);
  // A local package, such as a packed fork, is found from this repository.
  dependencies[name] = version.startsWith('file:') ? `file:${resolve(root, version.slice('file:'.length))}` : version;
}

mkdirSync(join(folder, 'examples'), { recursive: true });
// The tarball that the release publishes.
const packed = pack(folder);

/**
 * Writes a file of the project.
 *
 * @param {string} path - The path of the file in the project.
 * @param {string} text - Its content.
 */
const write = (path, text) => writeFileSync(join(folder, path), text);

write(
  'package.json',
  `${JSON.stringify(
    {
      name: 'consumer',
      private: true,
      type: 'module',
      dependencies: { [manifest.name]: `file:./${packed.filename}`, ...dependencies },
    },
    null,
    2,
  )}\n`,
);
for (const [mode, compilerOptions] of Object.entries(COMPILER_OPTIONS)) {
  write(
    `tsconfig.${mode}.json`,
    `${JSON.stringify({ compilerOptions, include: ['*.ts', 'examples/*.ts'] }, null, 2)}\n`,
  );
}
write('prelude.d.ts', PRELUDE);
for (const [name, text] of Object.entries(MODULES)) write(`examples/${name}`, text);
for (const { line, code } of examples) {
  write(`examples/line-${line}.ts`, `${code}\nexport {};\n`);
}

// The packages whose type declarations need a newer TypeScript than 5.2, the oldest version that this package
// supports: those of zod 4 use `NoInfer`, which TypeScript 5.4 added. tsconfig.floor.json, which CI checks with
// TypeScript 5.2, leaves out the README examples that import one; the checks with the newer versions keep them.
const newerTypeScript = new Set(['zod']);
const floorExcluded = examples
  .filter(({ code }) =>
    ts
      .preProcessFile(code, true, true)
      .importedFiles.some(({ fileName }) => newerTypeScript.has(packageOf(fileName) ?? '')),
  )
  .map(({ line }) => `examples/line-${line}.ts`);
write(
  'tsconfig.floor.json',
  `${JSON.stringify({ extends: './tsconfig.experimental.json', exclude: floorExcluded }, null, 2)}\n`,
);
write(
  'entries.ts',
  `${entries.map((entry, index) => `import * as entry${index} from '${entry}';\n`).join('')}` +
    `export const entries: object[] = [${entries.map((_, index) => `entry${index}`).join(', ')}];\n`,
);

// The smoke tests run on Node.js, Bun and Deno alike. Each one decorates a controller, through both builds in
// smoke.mjs, and creates an application with each driver for it, without listening on a port.
const runtime =
  'const runtime = globalThis.Bun ? `Bun ${Bun.version}` : globalThis.Deno ? `Deno ${Deno.version.deno}` : `Node.js ${process.version}`;\n';
const check = `class PingController {
  ping() {
    return { pong: true };
  }
}
// The decorators called as experimentalDecorators calls them: on the prototype, with the name and the descriptor of the
// method, and on the class.
other.Get('/ping')(PingController.prototype, 'ping', Object.getOwnPropertyDescriptor(PingController.prototype, 'ping'));
own.JsonController('/check')(PingController);
const expressApp = expressEntry.createExpressServer({ controllers: [PingController] });
if (typeof expressApp.listen !== 'function') throw new Error('createExpressServer made no Express application');
const koaApp = koaEntry.createKoaServer({ controllers: [PingController] });
if (typeof koaApp.callback !== 'function') throw new Error('createKoaServer made no Koa application');
`;
write(
  'smoke.mjs',
  `import { createRequire } from 'node:module';\n${runtime}` +
    `const require = createRequire(import.meta.url);\n` +
    `for (const entry of ${JSON.stringify(entries)}) {\n  await import(entry);\n  require(entry);\n}\n` +
    `const own = await import('${manifest.name}');\nconst other = require('${manifest.name}');\n` +
    `const expressEntry = await import('${manifest.name}/express');\nconst koaEntry = require('${manifest.name}/koa');\n` +
    `${check}console.log(\`\${runtime}: the import of every entry works, and each driver creates a server.\`);\n`,
);
write(
  'smoke.cjs',
  `${runtime}for (const entry of ${JSON.stringify(entries)}) require(entry);\n` +
    `const own = require('${manifest.name}');\nconst other = own;\n` +
    `const expressEntry = require('${manifest.name}/express');\nconst koaEntry = require('${manifest.name}/koa');\n` +
    `${check}console.log(\`\${runtime}: the require of every entry works, and each driver creates a server.\`);\n`,
);

execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: folder, stdio: 'inherit' });
console.log(`The project in ${folder} installs ${packed.filename}.`);
