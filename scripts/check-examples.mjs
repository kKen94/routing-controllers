// Type-checks the TypeScript examples of the documents against the build in dist/, as the code of an application that
// installed the package, once with the compiler settings of each kind of decorators that example-settings.mjs has. Each
// example is a module of its own, and the names it uses without declaring them come from the prelude of that file. The
// files exist only in memory, in a folder of the repository, so that the examples import the package by its name. This
// file is the same in class-transformer, class-validator and routing-controllers.
import { join } from 'node:path';
import ts from 'typescript';
import { DOCUMENTS, readExamples, root } from './documents.mjs';
import { COMPILER_OPTIONS, PRELUDE } from './example-settings.mjs';

const folder = join(root, 'examples');
const examples = DOCUMENTS.flatMap(document => readExamples(document).map(example => ({ document, ...example })));
/** @type {Map<string, string>} */
const files = new Map([[join(folder, 'prelude.d.ts'), PRELUDE]]);
/** @type {Map<string, { document: string; line: number }>} */
const places = new Map();
for (const { document, line, code } of examples) {
  const path = join(folder, `${document.replace('/', '-')}-${line}.ts`);
  // An example without import or export would be a script, whose declarations clash with those of the others.
  files.set(path, `${code}\nexport {};\n`);
  places.set(path, { document, line });
}

/** @type {string[]} */
const failures = [];
for (const [mode, settings] of Object.entries(COMPILER_OPTIONS)) {
  const { options, errors } = ts.convertCompilerOptionsFromJson(settings, root);
  if (errors.length > 0) throw new Error(ts.formatDiagnostics(errors, ts.createCompilerHost({})));
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = path => files.has(path) || fileExists.call(host, path);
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
    const place = diagnostic.file && places.get(diagnostic.file.fileName);
    if (diagnostic.file && place !== undefined && diagnostic.start !== undefined) {
      const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
      failures.push(`${place.document}:${place.line + line}:${character + 1} (${mode}): ${message}`);
    } else {
      failures.push(`(${mode}) ${ts.formatDiagnostic(diagnostic, host)}`);
    }
  }
}

if (failures.length > 0) {
  console.error(`The examples of the documents do not compile:\n${failures.join('\n')}`);
  process.exit(1);
}
const kinds = Object.keys(COMPILER_OPTIONS).join(' and ');
console.log(
  `The ${examples.length} TypeScript examples of ${DOCUMENTS.length} documents compile with ${kinds} decorators.`,
);
