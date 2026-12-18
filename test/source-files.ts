import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import ts from 'typescript';

// Readers of the files of the repository for the specs that check its conventions (naming.spec.ts,
// import-cycles.spec.ts). They read the syntax tree that the TypeScript compiler builds, without type checking, so
// that comments and strings never count as code. This file is the same in class-transformer, class-validator and
// routing-controllers.

/** The root folder of the repository. */
export const ROOT: string = join(__dirname, '..');

/**
 * Lists the files and folders under a folder of the repository, at any depth.
 *
 * @param folder - A folder from the repository root, such as `src`.
 * @returns Their paths from the repository root, with forward slashes on every platform.
 * @throws When the folder does not exist, so that a renamed folder cannot make a check pass by matching nothing.
 */
export function pathsUnder(folder: string): string[] {
  return readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' }).map(
    path => `${folder}/${path.split(sep).join('/')}`,
  );
}

/**
 * Lists the TypeScript files under a folder of the repository, at any depth.
 *
 * @param folder - A folder from the repository root, such as `src`.
 * @returns Their paths from the repository root.
 */
export function typeScriptFilesUnder(folder: string): string[] {
  return pathsUnder(folder).filter(path => path.endsWith('.ts'));
}

/**
 * Parses TypeScript code, without type checking.
 *
 * @param text - The code.
 * @param path - The path the code comes from, which the syntax tree keeps.
 * @returns The syntax tree.
 */
export function parseSource(text: string, path = 'fixture.ts'): ts.SourceFile {
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

/** The syntax trees read so far, by path: the files do not change while the tests run. */
const sources = new Map<string, ts.SourceFile>();

/**
 * Reads and parses a TypeScript file of the repository, once.
 *
 * @param path - Its path from the repository root.
 * @returns Its syntax tree.
 */
export function readSource(path: string): ts.SourceFile {
  let source = sources.get(path);
  if (!source) {
    source = parseSource(readFileSync(join(ROOT, path), 'utf8'), path);
    sources.set(path, source);
  }
  return source;
}

/**
 * The line a node starts on.
 *
 * @param source - The file of the node.
 * @param node - The node.
 * @returns The line number, from 1.
 */
function lineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

/** A module that a file refers to. */
export interface ModuleReference {
  /** The module as written, such as `./metadata-storage.js`; undefined when it is computed, so unknown. */
  readonly specifier: string | undefined;
  /** Whether the reference brings only types, which the compiler erases from the JavaScript. */
  readonly typeOnly: boolean;
  /** The line of the reference, from 1. */
  readonly line: number;
}

/**
 * Reads the module named by the first argument of an `import()` or `require()` call.
 *
 * @param call - The call.
 * @returns The module, or undefined when the argument is not a string written in full.
 */
function calledModule(call: ts.CallExpression): string | undefined {
  const [argument] = call.arguments;
  return argument && ts.isStringLiteralLike(argument) ? argument.text : undefined;
}

/**
 * Lists the modules a file refers to: imports and `export … from` in every form, `import x = require()`, `import()`
 * and `require()` calls, `import()` types and `/// <reference types>` directives.
 *
 * An `import { type A }` counts as a value import: with `verbatimModuleSyntax` it stays in the JavaScript as an
 * import of the module for its side effects.
 *
 * @param source - The syntax tree of the file.
 * @returns The references, in the order of the file.
 */
export function moduleReferencesOf(source: ts.SourceFile): ModuleReference[] {
  const references: ModuleReference[] = source.typeReferenceDirectives.map(directive => ({
    specifier: directive.fileName,
    typeOnly: true,
    line: source.getLineAndCharacterOfPosition(directive.pos).line + 1,
  }));
  const add = (node: ts.Node, specifier: string | undefined, typeOnly: boolean): void => {
    references.push({ specifier, typeOnly, line: lineOf(source, node) });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      add(node, node.moduleSpecifier.text, node.importClause?.isTypeOnly === true);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      add(node, node.moduleSpecifier.text, node.isTypeOnly);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const expression = node.moduleReference.expression;
      add(node, ts.isStringLiteral(expression) ? expression.text : undefined, node.isTypeOnly);
    } else if (ts.isImportTypeNode(node)) {
      const argument = node.argument;
      const literal = ts.isLiteralTypeNode(argument) ? argument.literal : undefined;
      add(node, literal && ts.isStringLiteral(literal) ? literal.text : undefined, true);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      add(node, calledModule(node), false);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return references;
}

/** A class that a file exports. */
export interface ExportedClass {
  /**
   * The name the class has at run time: its own name, or for an anonymous class expression the name of the constant
   * that holds it. Undefined for `export default class {}`.
   */
  readonly name: string | undefined;
  /** The line of the class, from 1. */
  readonly line: number;
}

/**
 * Tells whether a statement has a keyword such as `export` or `declare`.
 *
 * @param statement - A statement at the top of a file.
 * @param keyword - The keyword.
 * @returns Whether one of the modifiers of the statement is the keyword.
 */
function hasKeyword(statement: ts.Statement, keyword: ts.ModifierSyntaxKind): boolean {
  return ts.canHaveModifiers(statement) && (ts.getModifiers(statement) ?? []).some(({ kind }) => kind === keyword);
}

/**
 * Lists the classes a file declares at its top level, by the local name that refers to each.
 *
 * @param source - The syntax tree of the file.
 * @returns The classes, with whether the declaration itself is exported.
 */
function topLevelClassesOf(
  source: ts.SourceFile,
): { local: string | undefined; exported: boolean; cls: ExportedClass }[] {
  return source.statements.flatMap(statement => {
    const exported = hasKeyword(statement, ts.SyntaxKind.ExportKeyword);
    if (ts.isClassDeclaration(statement)) {
      const name = statement.name?.text;
      return [{ local: name, exported, cls: { name, line: lineOf(source, statement) } }];
    }
    if (!ts.isVariableStatement(statement)) return [];
    return statement.declarationList.declarations.flatMap(declaration => {
      const initializer = declaration.initializer;
      if (!ts.isIdentifier(declaration.name) || !initializer || !ts.isClassExpression(initializer)) return [];
      const local = declaration.name.text;
      return [{ local, exported, cls: { name: initializer.name?.text ?? local, line: lineOf(source, declaration) } }];
    });
  });
}

/**
 * Lists the classes a file exports: `export class`, `export default class`, `export const X = class`, and local
 * classes exported by `export { X }` or `export default X`. Classes re-exported from another module are left to that
 * module.
 *
 * @param source - The syntax tree of the file.
 * @returns The classes, in the order of the file.
 */
export function exportedClassesOf(source: ts.SourceFile): ExportedClass[] {
  const exportedNames = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement) && !statement.moduleSpecifier && statement.exportClause) {
      if (ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          exportedNames.add((element.propertyName ?? element.name).text);
        }
      }
    } else if (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)) {
      exportedNames.add(statement.expression.text);
    }
  }
  return topLevelClassesOf(source)
    .filter(({ local, exported }) => exported || (local !== undefined && exportedNames.has(local)))
    .map(({ cls }) => cls);
}

/**
 * Lists the statements of a file that are not an `export … from`, which an index file must not have: it only
 * re-exports other modules.
 *
 * @param source - The syntax tree of the file.
 * @returns Their lines.
 */
export function statementsBesidesReExports(source: ts.SourceFile): number[] {
  return source.statements
    .filter(statement => !(ts.isExportDeclaration(statement) && statement.moduleSpecifier))
    .map(statement => lineOf(source, statement));
}

/**
 * Tells whether a statement leaves no code in the JavaScript: an interface, a type alias, a declaration with
 * `declare`, an `import type` or an `export type`.
 *
 * @param statement - A statement at the top of a file.
 * @returns True when the compiler erases the statement.
 */
function declaresOnlyTypes(statement: ts.Statement): boolean {
  return (
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    hasKeyword(statement, ts.SyntaxKind.DeclareKeyword) ||
    (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly === true) ||
    (ts.isExportDeclaration(statement) && statement.isTypeOnly)
  );
}

/**
 * Lists the statements of a file that leave code in the JavaScript, which a file of types must not have.
 *
 * @param source - The syntax tree of the file.
 * @returns Their lines.
 */
export function statementsBesidesTypes(source: ts.SourceFile): number[] {
  return source.statements
    .filter(statement => !declaresOnlyTypes(statement))
    .map(statement => lineOf(source, statement));
}
