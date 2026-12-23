// Checks what the readers of the documents meet: that every link leads to a file and a heading that exist, that the
// README stays a front page, and that the tables fit a screen. This file is the same in class-transformer,
// class-validator and routing-controllers.
//
// - Links: the relative ones of every Markdown file, and those to a file of this repository on its main branch in any
//   file, such as a documentation comment. A link to another site, or to another repository, is not followed.
// - README.md: at most 300 lines and 20,000 characters, with a link to every guide of docs/. Its links are absolute,
//   since npm shows it too.
// - A guide has at most 600 lines: a longer one gives a part to another guide.
// - Tables of the README, the guides and MIGRATION.md: at most three columns, and cells of at most 120 characters.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { DOCUMENTS, GUIDES, readAnchors, readProse, root } from './documents.mjs';

const README = { lines: 300, characters: 20_000 };
const GUIDE_LINES = 600;
const TABLE = { columns: 3, characters: 120 };

/** @type {{ repository: { url: string } }} */
const { repository } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const onMain = `${repository.url.replace(/^git\+/, '').replace(/\.git$/, '')}/blob/main/`;
// The files of git, and the new ones that it does not ignore.
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root })
  .toString()
  .split('\n')
  .filter(file => /\.(?:md|[cm]?[jt]s|jsonc?|ya?ml)$/.test(file) && existsSync(join(root, file)));

/** @type {string[]} */
const failures = [];
let links = 0;

/**
 * Checks a link to a file of the repository.
 *
 * @param {string} place - The file and the line that hold the link.
 * @param {string} link - The link as it is written.
 * @param {string} target - The file it leads to, from the root of the repository, with the heading after a `#`.
 */
function checkLink(place, link, target) {
  links++;
  const [file = '', anchor] = target.split('#');
  if (!existsSync(join(root, file))) failures.push(`${place}: ${link} leads to no file`);
  else if (anchor && file.endsWith('.md') && !readAnchors(file).has(anchor)) {
    failures.push(`${place}: ${link} leads to no heading`);
  }
}

/**
 * Counts the lines of a text before a position.
 *
 * @param {string} text - The text.
 * @param {number} index - The position.
 * @returns {number} The number of the line, from 1.
 */
const lineAt = (text, index) => text.slice(0, index).split('\n').length;

for (const file of files) {
  const isMarkdown = file.endsWith('.md');
  const text = isMarkdown ? readProse(file) : readFileSync(join(root, file), 'utf8');
  for (const { 0: url, index } of text.matchAll(/https:\/\/github\.com\/[^\s)'"`>\]]+/g)) {
    if (url.startsWith(onMain)) checkLink(`${file}:${lineAt(text, index)}`, url, url.slice(onMain.length));
  }
  if (!isMarkdown) continue;
  for (const { 1: link = '', index } of text.matchAll(/(?:\]\(|^\[[^\]]+\]:\s+)([^)\s]+)/gm)) {
    if (/^[a-z]+:/.test(link)) continue;
    const place = `${file}:${lineAt(text, index)}`;
    if (file === 'README.md' && !link.startsWith('#'))
      failures.push(`${place}: ${link} is relative, and npm breaks it`);
    checkLink(place, link, link.startsWith('#') ? file + link : posix.join(dirname(file), link));
  }
  // A link such as [the guide][guide], whose address is at the end of the file.
  for (const { 1: name = '', index } of text.matchAll(/\]\[([^\]]+)\]/g)) {
    if (!text.toLowerCase().includes(`\n[${name.toLowerCase()}]:`)) {
      failures.push(`${file}:${lineAt(text, index)}: [${name}] has no address`);
    }
  }
}

const readme = readFileSync(join(root, 'README.md'), 'utf8');
const size = { lines: readme.trimEnd().split('\n').length, characters: [...readme].length };
if (size.lines > README.lines) failures.push(`README.md has ${size.lines} lines, over ${README.lines}`);
if (size.characters > README.characters) {
  failures.push(`README.md has ${size.characters} characters, over ${README.characters}`);
}
for (const guide of GUIDES) {
  if (!files.includes(guide)) failures.push(`${guide}: git ignores it`);
  if (!readme.includes(onMain + guide)) failures.push(`README.md: no link to ${guide}`);
  const lines = readFileSync(join(root, guide), 'utf8').trimEnd().split('\n').length;
  if (lines > GUIDE_LINES) failures.push(`${guide} has ${lines} lines, over ${GUIDE_LINES}`);
}

for (const document of DOCUMENTS) {
  const prose = readProse(document).split('\n');
  const lines = readFileSync(join(root, document), 'utf8').split('\n');
  for (const [index, line] of lines.entries()) {
    if (!/^\s*\|/.test(prose[index] ?? '')) continue;
    // The text that a reader sees: a link counts as its text. A bar of a cell is written as \|.
    const cells = line
      .replaceAll(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .trim()
      .split(/(?<!\\)\|/)
      .slice(1, -1);
    const longest = Math.max(...cells.map(cell => cell.trim().length));
    const place = `${document}:${index + 1}`;
    if (cells.length > TABLE.columns) failures.push(`${place}: ${cells.length} columns, over ${TABLE.columns}`);
    if (longest > TABLE.characters && !/^[\s|:-]+$/.test(line)) {
      failures.push(`${place}: a cell of ${longest} characters, over ${TABLE.characters}`);
    }
  }
}

if (failures.length > 0) {
  console.error(`The documents need a look:\n${failures.join('\n')}`);
  process.exit(1);
}
console.log(
  `The ${links} links to files of the repository lead somewhere. README.md has ${size.lines} lines and ` +
    `${size.characters} characters, of ${README.lines} and ${README.characters}.`,
);
