// Builds the ESM and the CommonJS versions of the library into dist/.
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';

/**
 * @param {string} project - The configuration to compile.
 * @param {string[]} options - The options that change it.
 */
const tsc = (project, ...options) =>
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', project, ...options], { stdio: 'inherit' });

rmSync('dist', { recursive: true, force: true });
for (const project of ['tsconfig.json', 'tsconfig.cjs.json']) {
  // Editors read the documentation comments in the declarations: the JavaScript goes without any, a fifth of the
  // tarball. TypeScript removes the comments of all the files that it writes, or of none, so it writes them apart. It
  // keeps the `/*!` of the files that derive from another library.
  tsc(project, '--emitDeclarationOnly');
  tsc(project, '--removeComments', '--declaration', 'false', '--isolatedDeclarations', 'false');
}
// The package is "type": "module": this file makes Node read the files in dist/cjs as CommonJS.
writeFileSync('dist/cjs/package.json', '{\n  "type": "commonjs"\n}\n');
