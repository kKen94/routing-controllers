// Type-checks the TypeScript examples of README.md against the build in dist/, as the code of an application that
// installed the package, with experimentalDecorators, the decorators the library supports: each example is a module of
// its own, the names it uses without declaring them come from the prelude of readme-examples.mjs, and so do the modules
// of the application that it imports by a relative path. The files exist only in memory, in a folder of the
// repository, so that the examples import the package by its name, and the frameworks from node_modules.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { COMPILER_OPTIONS, MODULES, PRELUDE, readExamples } from './readme-examples.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const folder = join(root, 'readme-examples');
const examples = readExamples(join(root, 'README.md'));
/** @type {Map<string, string>} */
const files = new Map([[join(folder, 'prelude.d.ts'), PRELUDE]]);
for (const [name, text] of Object.entries(MODULES)) files.set(join(folder, name), text);
/** @type {Map<string, number>} */
const startLines = new Map();
for (const { line, code } of examples) {
  const path = join(folder, `line-${line}.ts`);
  // An example without import or export would be a script, whose declarations clash with those of the others.
  files.set(path, `${code}\nexport {};\n`);
  startLines.set(path, line);
}

/** @type {string[]} */
const failures = [];
for (const [mode, settings] of Object.entries(COMPILER_OPTIONS)) {
  const { options, errors } = ts.convertCompilerOptionsFromJson(settings, root);
  if (errors.length > 0) throw new Error(ts.formatDiagnostics(errors, ts.createCompilerHost({})));
  const host = ts.createCompilerHost(options);
  const { fileExists, directoryExists, readFile, getSourceFile } = host;
  host.fileExists = path => files.has(path) || fileExists.call(host, path);
  // The folder of the examples exists only in memory: without this, the relative imports would not look into it.
  host.directoryExists = path => path === folder || (directoryExists?.call(host, path) ?? true);
  host.readFile = path => files.get(path) ?? readFile.call(host, path);
  host.getSourceFile = (path, languageVersion, ...rest) => {
    const text = files.get(path);
    return text === undefined
      ? getSourceFile.call(host, path, languageVersion, ...rest)
      : ts.createSourceFile(path, text, languageVersion);
  };
  const program = ts.createProgram([...files.keys()], options, host);
  for (const diagnostic of ts.getPreEmitDiagnostics(program)) {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    const start = diagnostic.file && startLines.get(diagnostic.file.fileName);
    if (diagnostic.file && start !== undefined && diagnostic.start !== undefined) {
      const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
      failures.push(`README.md:${start + line}:${character + 1} (${mode}): ${message}`);
    } else {
      failures.push(`(${mode}) ${ts.formatDiagnostic(diagnostic, host)}`);
    }
  }
}

if (failures.length > 0) {
  console.error(`The examples of README.md do not compile:\n${failures.join('\n')}`);
  process.exit(1);
}
console.log(`The ${examples.length} TypeScript examples of README.md compile with experimentalDecorators.`);
