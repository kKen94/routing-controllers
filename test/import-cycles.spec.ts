import { posix } from 'node:path';
import type ts from 'typescript';
import { moduleReferencesOf, parseSource, readSource, typeScriptFilesUnder } from './source-files';

// No module of src/ imports itself through other modules. In a cycle, which module runs first depends on which one
// the application loads first, and a module can then use a class or a constant of another before that one has run.
// References that bring only types (import type, export type, import() types) are left out: the compiler erases
// them, so they make no module wait for another at run time. This file is the same in class-transformer,
// class-validator and routing-controllers.

/** The value imports between the files of a set, and the relative imports that lead to none of them. */
interface ImportGraph {
  /** For each file, the files it imports, in the order of its imports. */
  readonly edges: ReadonlyMap<string, readonly string[]>;
  /** The relative or computed imports that resolve to no file of the set, as `path:line module`. */
  readonly unresolved: readonly string[];
}

/**
 * Resolves a relative import to a file of the set, as TypeScript does for the `.js` extension of Node.js ESM, for an
 * import without extension and for a folder with an index file.
 *
 * @param from - The importing file.
 * @param specifier - The relative module, such as `../utils/index.js`.
 * @param files - The files of the set.
 * @returns The imported file, or undefined when no file of the set matches.
 */
function resolveRelative(from: string, specifier: string, files: ReadonlySet<string>): string | undefined {
  const base = posix.join(posix.dirname(from), specifier);
  return [base.replace(/\.js$/, '.ts'), `${base}.ts`, `${base}/index.ts`].find(candidate => files.has(candidate));
}

/**
 * Builds the graph of the value imports between files.
 *
 * @param sources - The syntax tree of each file, by path.
 * @returns The graph.
 */
function importGraphOf(sources: ReadonlyMap<string, ts.SourceFile>): ImportGraph {
  const files = new Set(sources.keys());
  const edges = new Map<string, string[]>();
  const unresolved: string[] = [];
  for (const [path, source] of sources) {
    const targets: string[] = [];
    for (const { specifier, typeOnly, line } of moduleReferencesOf(source)) {
      if (typeOnly || (specifier !== undefined && !specifier.startsWith('.'))) continue;
      const target = specifier === undefined ? undefined : resolveRelative(path, specifier, files);
      if (target === undefined) unresolved.push(`${path}:${line} ${specifier ?? '(computed)'}`);
      else targets.push(target);
    }
    edges.set(path, targets);
  }
  return { edges, unresolved };
}

/**
 * Finds the cycles of a graph: its strongly connected components (Tarjan's algorithm) with more than one file, or
 * with a file that imports itself.
 *
 * @param edges - For each file, the files it imports.
 * @returns Each cycle as its files in alphabetical order, the cycles in the order of their first file.
 */
function cyclesOf(edges: ReadonlyMap<string, readonly string[]>): string[][] {
  const indexes = new Map<string, number>();
  const lowLinks = new Map<string, number>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const visit = (file: string): void => {
    const index = indexes.size;
    indexes.set(file, index);
    lowLinks.set(file, index);
    stack.push(file);
    for (const target of edges.get(file) ?? []) {
      if (!indexes.has(target)) visit(target);
      if (stack.includes(target)) {
        lowLinks.set(file, Math.min(lowLinks.get(file) ?? index, lowLinks.get(target) ?? index));
      }
    }
    if (lowLinks.get(file) !== index) return;
    const component = stack.splice(stack.indexOf(file));
    if (component.length > 1 || (edges.get(file) ?? []).includes(file)) cycles.push(component.sort());
  };
  for (const file of edges.keys()) {
    if (!indexes.has(file)) visit(file);
  }
  return cycles.sort((first, second) => (first[0] ?? '').localeCompare(second[0] ?? ''));
}

/**
 * Builds the import graph of files given as text, for the tests of the readers.
 *
 * @param files - The code of each file, by path.
 * @returns The graph.
 */
function importGraphOfTexts(files: Record<string, string>): ImportGraph {
  return importGraphOf(new Map(Object.entries(files).map(([path, text]) => [path, parseSource(text, path)])));
}

describe('import cycles', () => {
  it('has no cycle among the value imports of src/', () => {
    const files = typeScriptFilesUnder('src');
    const { edges, unresolved } = importGraphOf(new Map(files.map(path => [path, readSource(path)])));

    expect(files.length).toBeGreaterThan(0);
    expect([...edges.values()].flat().length).toBeGreaterThan(0);
    expect(unresolved).toEqual([]);
    expect(cyclesOf(edges)).toEqual([]);
  });
});

describe('the readers the import cycles rely on', () => {
  it('find cycles of any length, and files that import themselves', () => {
    const { edges } = importGraphOfTexts({
      'src/a.ts': "import { b } from './b.js';",
      'src/b.ts': "import { c } from './sub/c.js';",
      'src/sub/c.ts': "export { a } from '../a.js';",
      'src/d.ts': "import { d } from './d.js';",
      'src/e.ts': "import { a } from './a.js';",
    });

    expect(cyclesOf(edges)).toEqual([['src/a.ts', 'src/b.ts', 'src/sub/c.ts'], ['src/d.ts']]);
  });

  it('leave out the references that bring only types', () => {
    const { edges } = importGraphOfTexts({
      'src/a.ts': "import type { B } from './b.js';\nexport type { C } from './c.js';",
      'src/b.ts': "import { a } from './a.js';",
      'src/c.ts': "type A = typeof import('./a.js');\nimport { b } from './b.js';",
    });

    expect(edges.get('src/a.ts')).toEqual([]);
    expect(cyclesOf(edges)).toEqual([]);
  });

  it('resolve imports without extension and of folders, and report the ones they cannot resolve', () => {
    const { edges, unresolved } = importGraphOfTexts({
      'src/a.ts': "import { b } from './b';\nimport { c } from './c';\nimport { d } from 'package';",
      'src/b.ts': "import { e } from './missing.js';\nconst f = import(name);",
      'src/c/index.ts': '',
    });

    expect(edges.get('src/a.ts')).toEqual(['src/b.ts', 'src/c/index.ts']);
    expect(unresolved).toEqual(['src/b.ts:1 ./missing.js', 'src/b.ts:2 (computed)']);
  });
});
