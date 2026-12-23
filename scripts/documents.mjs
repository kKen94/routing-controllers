// The documents of the repository, as check-documents.mjs, check-examples.mjs and create-consumer.mjs read them. This
// file is the same in class-transformer, class-validator and routing-controllers.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));

/** The guides, by their paths in the repository. */
export const GUIDES = readdirSync(join(root, 'docs'))
  .filter(name => name.endsWith('.md'))
  .map(name => `docs/${name}`);

/** The documents whose TypeScript examples compile. */
export const DOCUMENTS = ['README.md', 'MIGRATION.md', ...GUIDES];

const OPENING_FENCE = /^( *)(`{3,}|~{3,})\s*(\S*)/;
const SKIPPED = /^<!-- not compiled: .+ -->$/;

/**
 * Reads the examples of a document: its code blocks fenced as `typescript` or `ts`, but the ones that follow a line
 * `<!-- not compiled: <reason> -->`.
 *
 * @param {string} document - The path of the document in the repository.
 * @returns {{ line: number; code: string }[]} Each example with the line of the document where its code starts.
 */
export function readExamples(document) {
  const lines = readFileSync(join(root, document), 'utf8').split('\n');
  /** @type {{ line: number; code: string }[]} */
  const examples = [];
  for (let index = 0; index < lines.length; index++) {
    const opening = OPENING_FENCE.exec(lines[index] ?? '');
    if (!opening) continue;
    const [, indent = '', fence = '', language] = opening;
    // The block ends at a line of the same fence character, at least as long as the opening fence.
    const closing = lines.findIndex((line, after) => {
      const trimmed = line.trim();
      return after > index && trimmed.length >= fence.length && [...trimmed].every(char => char === fence[0]);
    });
    const end = closing === -1 ? lines.length : closing;
    // Prettier puts a blank line between the comment and the block.
    const before = lines.slice(0, index).findLast(line => line.trim() !== '') ?? '';
    if ((language === 'typescript' || language === 'ts') && !SKIPPED.test(before.trim())) {
      const code = lines.slice(index + 1, end).map(line => line.slice(indent.length));
      examples.push({ line: index + 2, code: code.join('\n') });
    }
    index = end;
  }
  return examples;
}

/**
 * Reads the text of a document without its code, which keeps its lines: the fenced blocks become empty lines, and the
 * code between backticks becomes spaces.
 *
 * @param {string} document - The path of the document in the repository.
 * @returns {string} The text.
 */
export function readProse(document) {
  /** @type {string | undefined} */
  let fence;
  const lines = readFileSync(join(root, document), 'utf8')
    .split('\n')
    .map(line => {
      const marker = OPENING_FENCE.exec(line)?.[2];
      if (marker === undefined) return fence === undefined ? line : '';
      if (fence === undefined) fence = marker;
      else if (marker.startsWith(fence)) fence = undefined;
      return '';
    });
  return lines.join('\n').replaceAll(/`[^`]+`/g, code => code.replaceAll(/[^\n]/g, ' '));
}

/**
 * Reads the names that GitHub gives to the headings of a document, which the links to them end with.
 *
 * @param {string} document - The path of the document in the repository.
 * @returns {Set<string>} The names, without the `#`.
 */
export function readAnchors(document) {
  // readProse blanks the code of the headings too: it only tells which lines are headings.
  const prose = readProse(document).split('\n');
  const lines = readFileSync(join(root, document), 'utf8').split('\n');
  /** @type {Set<string>} */
  const anchors = new Set();
  for (const [index, line] of lines.entries()) {
    const heading = /^#{1,6} /.test(prose[index] ?? '') ? line.replace(/^#+ /, '') : undefined;
    if (heading === undefined) continue;
    const text = heading.replaceAll(/\[([^\]]+)\](\([^)]*\)|\[[^\]]*\])/g, '$1').toLowerCase();
    const name = text.replaceAll(/[^\p{L}\p{N}\s_-]/gu, '').replaceAll(/\s/g, '-');
    let anchor = name;
    for (let count = 1; anchors.has(anchor); count++) anchor = `${name}-${count}`;
    anchors.add(anchor);
  }
  return anchors;
}
