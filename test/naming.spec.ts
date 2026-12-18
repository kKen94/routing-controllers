import { CHECKED_FOLDERS, EXCEPTIONS, FOLDER_OF_ROLE, FORBIDDEN_MODULES } from './naming.config';
import {
  exportedClassesOf,
  moduleReferencesOf,
  parseSource,
  pathsUnder,
  readSource,
  statementsBesidesReExports,
  statementsBesidesTypes,
  typeScriptFilesUnder,
} from './source-files';

// The naming conventions of the project, checked on every file so that they hold as the code grows. This file is the
// same in class-transformer, class-validator and routing-controllers; naming.config.ts holds what each one adds.
// - Every file and folder under the CHECKED_FOLDERS is named in dash-case: lowercase words joined by dashes, then
//   dot-separated parts such as a role suffix and the extension (metadata-storage.ts, expose.decorator.ts).
// - In src/, a role suffix and the folder of that role go together, both ways (FOLDER_OF_ROLE), and no other role
//   suffix is used.
// - Only index.ts sits at the root of src/, and an index file only re-exports other modules.
// - A file of types (.interface.ts, .type.ts) leaves no code in the JavaScript, which is why the coverage leaves
//   index files and files of types out.
// - An exported class lives in the file named after it (MetadataStorage in metadata-storage.ts).
// - src/ never refers to the FORBIDDEN_MODULES.
// The rules read the syntax tree of the files (source-files.ts), never their text, so that a comment or a string
// cannot pass for code. Each rule also fails when it sees nothing to check, so that a renamed folder cannot make it
// pass by matching nothing, and the readers it relies on are tested on examples at the end of this file.

/** Dash-case: lowercase words joined by dashes, then dot-separated parts of the same form. */
const DASH_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*$/;

/** A file or folder that breaks a rule, with the change that would fix it. */
interface Violation {
  readonly path: string;
  readonly line?: number;
  readonly fix: string;
}

/** A rule of the conventions. */
interface Rule {
  /** The key of the rule in EXCEPTIONS. */
  readonly id: string;
  /** What the rule asks, as the title of its test. */
  readonly title: string;
  /** Checks the repository: how many files, folders or classes the rule looked at, and the ones that break it. */
  readonly check: () => { checked: number; violations: Violation[] };
}

/**
 * Reads the role suffix of a file name: `decorator` in `expose.decorator.ts`, none in `metadata-storage.ts`.
 *
 * @param path - A file path.
 * @returns The part before the extension when the name has one, otherwise undefined.
 */
function roleOf(path: string): string | undefined {
  const parts = (path.split('/').at(-1) ?? '').split('.');
  return parts.length > 2 ? parts.at(-2) : undefined;
}

/**
 * Lists the folders a path sits in.
 *
 * @param path - A file path from the repository root.
 * @returns Its folder names, from the outermost.
 */
function foldersOf(path: string): string[] {
  return path.split('/').slice(0, -1);
}

/**
 * Writes a class name in dash-case: `metadata-storage` for `MetadataStorage`, `http-error` for `HTTPError`.
 *
 * @param name - A class name in PascalCase.
 * @returns The name of the file the class belongs in, without the extension.
 */
function dashCaseOf(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}

/**
 * Writes a violation for the report of a test: the place, then the fix.
 *
 * @param violation - The violation.
 * @returns `path:line fix`.
 */
function describeViolation({ path, line, fix }: Violation): string {
  return `${line === undefined ? path : `${path}:${line}`}: ${fix}`;
}

const sourceFiles = typeScriptFilesUnder('src');
const roles = Object.keys(FOLDER_OF_ROLE);
const folders = [...new Set(Object.values(FOLDER_OF_ROLE))];

const RULES: Rule[] = [
  ...CHECKED_FOLDERS.map(folder => ({
    id: 'dash-case',
    title: `names every file and folder under ${folder}/ in dash-case`,
    check: () => {
      const paths = pathsUnder(folder);
      const violations = paths
        .filter(path => path.split('/').some(segment => !DASH_CASE.test(segment)))
        .map(path => ({
          path,
          fix: 'rename it in dash-case: lowercase words joined by dashes, then the dotted parts',
        }));
      return { checked: paths.length, violations };
    },
  })),
  ...roles.map(role => ({
    id: 'role-folder',
    title: `keeps the .${role}.ts files of src/ in folders named ${FOLDER_OF_ROLE[role]}`,
    check: () => {
      const folder = FOLDER_OF_ROLE[role] ?? '';
      const files = sourceFiles.filter(path => roleOf(path) === role);
      const violations = files
        .filter(path => !foldersOf(path).includes(folder))
        .map(path => ({ path, fix: `move it into a ${folder} folder, or give it the role of its folder` }));
      return { checked: files.length, violations };
    },
  })),
  ...folders.map(folder => ({
    id: 'folder-role',
    title: `gives every file of the ${folder} folders of src/ the suffix of the folder`,
    check: () => {
      const suffixes = roles.filter(role => FOLDER_OF_ROLE[role] === folder);
      const files = sourceFiles.filter(path => foldersOf(path).includes(folder) && !path.endsWith('/index.ts'));
      const violations = files
        .filter(path => !suffixes.includes(roleOf(path) ?? ''))
        .map(path => ({ path, fix: `name it *.${suffixes.join('.ts or *.')}.ts, or move it out of ${folder}/` }));
      return { checked: files.length, violations };
    },
  })),
  {
    id: 'listed-roles',
    title: 'uses no role suffix in src/ other than the listed ones',
    check: () => {
      const files = sourceFiles.filter(path => roleOf(path) !== undefined);
      const violations = files
        .filter(path => !roles.includes(roleOf(path) ?? ''))
        .map(path => ({ path, fix: 'use a listed role, or add the role and its folder to FOLDER_OF_ROLE' }));
      return { checked: files.length, violations };
    },
  },
  {
    id: 'root-files',
    title: 'keeps only index.ts at the root of src/',
    check: () => {
      const files = sourceFiles.filter(path => foldersOf(path).length === 1);
      const violations = files
        .filter(path => path !== 'src/index.ts')
        .map(path => ({ path, fix: 'move it into the folder of its role' }));
      return { checked: files.length, violations };
    },
  },
  {
    id: 'index-files',
    title: 'lets an index file of src/ only re-export other modules',
    check: () => {
      const files = sourceFiles.filter(path => path.endsWith('/index.ts'));
      const violations = files.flatMap(path =>
        statementsBesidesReExports(readSource(path)).map(line => ({
          path,
          line,
          fix: 'move this statement to a module of its own, and re-export it with export … from',
        })),
      );
      return { checked: files.length, violations };
    },
  },
  {
    id: 'type-files',
    title: 'keeps code out of the .interface.ts and .type.ts files of src/',
    check: () => {
      const files = sourceFiles.filter(path => ['interface', 'type'].includes(roleOf(path) ?? ''));
      const violations = files.flatMap(path =>
        statementsBesidesTypes(readSource(path)).map(line => ({
          path,
          line,
          fix: 'keep only interfaces, types, declare, import type and export type here: move this to a module',
        })),
      );
      return { checked: files.length, violations };
    },
  },
  {
    id: 'class-files',
    title: 'puts every exported class of src/ in the file named after it',
    check: () => {
      const classes = sourceFiles.flatMap(path => exportedClassesOf(readSource(path)).map(cls => ({ path, ...cls })));
      const violations = classes
        .filter(({ path, name }) => name === undefined || !path.endsWith(`/${dashCaseOf(name)}.ts`))
        .map(({ path, line, name }) => ({
          path,
          line,
          fix: name === undefined ? 'give the class a name' : `move the class ${name} to ${dashCaseOf(name)}.ts`,
        }));
      return { checked: classes.length, violations };
    },
  },
  {
    id: 'forbidden-modules',
    title: 'never refers to a forbidden module from src/',
    check: () => {
      const violations = sourceFiles.flatMap(path =>
        moduleReferencesOf(readSource(path)).flatMap(({ specifier, line }): Violation[] => {
          if (specifier === undefined) {
            return [{ path, line, fix: 'name the module with a string, so that this rule can check it' }];
          }
          const forbidden = Object.keys(FORBIDDEN_MODULES).find(
            module => specifier === module || specifier.startsWith(`${module}/`),
          );
          return forbidden === undefined
            ? []
            : [{ path, line, fix: `drop the reference to ${forbidden}: ${FORBIDDEN_MODULES[forbidden]}` }];
        }),
      );
      return { checked: sourceFiles.length, violations };
    },
  },
];

describe('naming conventions', () => {
  it.each(RULES)('$title', ({ id, check }) => {
    const { checked, violations } = check();
    const excepted = EXCEPTIONS[id] ?? {};

    expect(checked).toBeGreaterThan(0);
    expect(violations.filter(({ path }) => !(path in excepted)).map(describeViolation)).toEqual([]);
  });

  it('lists only exceptions that still apply', () => {
    const expired = Object.entries(EXCEPTIONS).flatMap(([id, paths]) => {
      const violations = RULES.filter(rule => rule.id === id).flatMap(rule => rule.check().violations);
      return Object.keys(paths)
        .filter(path => !violations.some(violation => violation.path === path))
        .map(path => `${id}: ${path}`);
    });

    expect(expired).toEqual([]);
  });
});

describe('the readers the naming conventions rely on', () => {
  it('accept dash-case names and refuse others', () => {
    const valid = ['metadata-storage.ts', 'expose.decorator.ts', 'tsconfig.json', 'v2', 'class-transformer'];
    const invalid = ['MetadataStorage.ts', 'metadata_storage.ts', 'metadata--storage.ts', '-a.ts', 'a..ts', '.hidden'];

    expect(valid.filter(name => !DASH_CASE.test(name))).toEqual([]);
    expect(invalid.filter(name => DASH_CASE.test(name))).toEqual([]);
  });

  it('read the role of a file from its suffix', () => {
    const paths = ['src/decorators/expose.decorator.ts', 'src/metadata/metadata-storage.ts', 'src/index.ts'];

    expect(paths.map(roleOf)).toEqual(['decorator', undefined, undefined]);
  });

  it('write class names in dash-case', () => {
    const names = ['MetadataStorage', 'HTTPError', 'Http2Server', 'A'];

    expect(names.map(dashCaseOf)).toEqual(['metadata-storage', 'http-error', 'http2-server', 'a']);
  });

  it('find the modules of every kind of reference', () => {
    const source = parseSource(
      [
        '/// <reference types="m1" />',
        "import a from 'm2';",
        "import { b } from 'm3';",
        "import * as c from 'm4';",
        "import 'm5';",
        "import type { D } from 'm6';",
        "import { type E } from 'm7';",
        "export * from 'm8';",
        "export * as f from 'm9';",
        "export { g } from 'm10';",
        "export type { H } from 'm11';",
        "import i = require('m12');",
        "const j = require('m13');",
        "const k = import('m14');",
        'const l = import(`m15`);',
        "type M = typeof import('m16');",
        'const n = import(name);',
        'const o = require(name);',
      ].join('\n'),
    );

    expect(moduleReferencesOf(source).map(({ specifier, typeOnly, line }) => [specifier, typeOnly, line])).toEqual([
      ['m1', true, 1],
      ['m2', false, 2],
      ['m3', false, 3],
      ['m4', false, 4],
      ['m5', false, 5],
      ['m6', true, 6],
      ['m7', false, 7],
      ['m8', false, 8],
      ['m9', false, 9],
      ['m10', false, 10],
      ['m11', true, 11],
      ['m12', false, 12],
      ['m13', false, 13],
      ['m14', false, 14],
      ['m15', false, 15],
      ['m16', true, 16],
      [undefined, false, 17],
      [undefined, false, 18],
    ]);
  });

  it('find no module in comments, strings and other calls', () => {
    const source = parseSource(
      [
        "// import a from 'c1';",
        "/* const b = require('c2'); */",
        "/** {@link import('c3')} */",
        'const d = "import e from \'s1\'";',
        "const f = `require('s2')`;",
        "class G { #import(name: string) { return name; } h() { return this.#import('p1'); } }",
        "loader.require('p2');",
        "importModule('p3');",
      ].join('\n'),
    );

    expect(moduleReferencesOf(source)).toEqual([]);
  });

  it('find the exported classes in every form', () => {
    const source = parseSource(
      [
        'export class A {}',
        'export abstract class B {}',
        'export default class C {}',
        'export declare class D {}',
        'class E {}',
        'export { E };',
        'class F {}',
        'export { F as G };',
        'class H {}',
        'export default H;',
        'export const I = class {};',
        'export const J = class K {};',
        'export default class {}',
      ].join('\n'),
    );

    expect(exportedClassesOf(source).map(({ name, line }) => [name, line])).toEqual([
      ['A', 1],
      ['B', 2],
      ['C', 3],
      ['D', 4],
      ['E', 5],
      ['F', 7],
      ['H', 9],
      ['I', 11],
      ['K', 12],
      [undefined, 13],
    ]);
  });

  it('find no exported class in other declarations, comments and strings', () => {
    const source = parseSource(
      [
        'class A {}',
        '// export class B {}',
        "const c = 'export class C {}';",
        'export interface D {}',
        'export type E = { e: string };',
        'export function f() { return class G {}; }',
        "export { H } from './h.js';",
        "export * from './i.js';",
        'export const j = 1;',
        'export const K = makeClass();',
      ].join('\n'),
    );

    expect(exportedClassesOf(source)).toEqual([]);
  });

  it('tell re-exports from other statements', () => {
    const reExports = ["export * from './a.js';", "export * as b from './b.js';", "export { c } from './c.js';"];
    const others = ["import { d } from './d.js';", 'export { d };', 'export const e = 1;', 'function f() {}'];

    expect(
      statementsBesidesReExports(parseSource([...reExports, "export type { G } from './g.js';"].join('\n'))),
    ).toEqual([]);
    expect(statementsBesidesReExports(parseSource(others.join('\n')))).toEqual([1, 2, 3, 4]);
  });

  it('tell types from code', () => {
    const types = [
      "import type { A } from './a.js';",
      'export interface B { a: A }',
      'export type C = B[];',
      'export declare const d: C;',
      "declare module './e.js' { interface E { b: B } }",
    ];
    const code = [
      "import { D } from './d.js';",
      "import { type E } from './e.js';",
      'export const f = 1;',
      'export function g() {}',
      'export class H {}',
      'export enum I { J }',
    ];

    expect(statementsBesidesTypes(parseSource([...types, "export type { K } from './k.js';"].join('\n')))).toEqual([]);
    expect(statementsBesidesTypes(parseSource(code.join('\n')))).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
