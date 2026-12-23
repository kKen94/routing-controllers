import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as classTransformer from '@kken94/class-transformer';
import * as classValidator from '@kken94/class-validator';
import * as jsonSchema from '@kken94/class-validator/json-schema';
import * as bson from 'bson';
import ts from 'typescript';
import * as root from '../../src';
import * as express from '../../src/express';
import * as openapi from '../../src/openapi';

const ROOT = join(__dirname, '..', '..');

/** The text of README.md, of MIGRATION.md and of the guides in docs/. */
export const DOCUMENTS = ['README.md', 'MIGRATION.md', ...readdirSync(join(ROOT, 'docs')).map(name => `docs/${name}`)]
  .map(name => readFileSync(join(ROOT, name), 'utf8'))
  .join('\n');

/** The modules that the examples import, but those of Node.js. */
const MODULES: Record<string, unknown> = {
  '@kken94/class-transformer': classTransformer,
  '@kken94/class-validator': classValidator,
  '@kken94/class-validator/json-schema': jsonSchema,
  '@kken94/routing-controllers': root,
  '@kken94/routing-controllers/express': express,
  '@kken94/routing-controllers/openapi': openapi,
  bson,
};

/**
 * The only code block of the documents in a language that holds a text.
 */
export function blockOf(language: string, text: string): string {
  const [, ...parts] = DOCUMENTS.split(`\n\`\`\`${language}\n`);
  const found = parts.map(part => part.slice(0, part.indexOf('\n```'))).filter(block => block.includes(text));
  if (found.length !== 1)
    throw new Error(`The documents have ${String(found.length)} ${language} blocks with ${text}.`);
  return found[0]!;
}

/**
 * What the only example of the documents that holds a text exports, run as it is written there.
 *
 * @param text - The text that finds the example.
 * @param globals - The names that the example uses without declaring them, such as a logger of the application.
 */
export function exportsOf(text: string, globals: Record<string, unknown> = {}): Record<string, unknown> {
  const { outputText } = ts.transpileModule(blockOf('typescript', text), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
      // As the applications that declare their fields without initializers need it.
      useDefineForClassFields: false,
    },
  });
  // An indirect eval runs in the global scope of the test, whose Array and Reflect are those of the library.
  const names = ['exports', 'require', ...Object.keys(globals)].join(', ');
  const run = globalThis.eval(`(function (${names}) {${outputText}\n})`) as (...values: unknown[]) => void;
  const exported = {};
  const load = createRequire(__filename);
  const read = (name: string): unknown => MODULES[name] ?? load(name.startsWith('file:') ? fileURLToPath(name) : name);
  run(exported, read, ...Object.values(globals));
  return exported;
}
