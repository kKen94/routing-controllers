// Checks that the release notes that CD writes from CHANGELOG.md fit in a GitHub release, whose notes GitHub refuses
// over 125,000 characters. CD writes them in the step that packs the release, in
// .github/workflows/continuous-deployment-workflow.yml: the section of the version, from its heading to the next
// heading of a version, then the link definitions of the file. It publishes the release once the version is on
// npm, so notes that are too long would fail the release halfway. The check measures every section, as CD would write
// its notes: on develop, the one of [Unreleased] becomes the section of the next version, and on a release commit the
// section of the version sits under a new, empty [Unreleased]. A longer text belongs in a file of its own, as the
// migration guide is in MIGRATION.md.
import { readFileSync } from 'node:fs';

const LIMIT = 125_000;
const HEADING = /^## /;
const LINK_DEFINITION = /^\[[^\]]+\]: /;

const lines = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').split('\n');
const definitions = lines.filter(line => LINK_DEFINITION.test(line));
const starts = lines.flatMap((line, index) => (HEADING.test(line) ? [index] : []));
if (starts.length === 0) throw new Error('CHANGELOG.md has no heading of a version, such as ## [Unreleased].');

const sections = starts.map((start, index) => {
  const section = lines.slice(start + 1, starts[index + 1] ?? lines.length);
  // As the step of CD writes them: the section, an empty line, the link definitions, each line ending with a newline.
  const notes = [...section, '', ...definitions].map(line => `${line}\n`).join('');
  // GitHub counts characters, which a string of JavaScript holds as one or two code units.
  return { heading: (lines[start] ?? '').slice(3), length: [...notes].length };
});
const longest = sections.reduce((found, section) => (section.length > found.length ? section : found));

if (longest.length > LIMIT) {
  console.error(
    `The release notes of ${longest.heading} have ${longest.length} characters, over the ${LIMIT} that GitHub takes: ` +
      'move the longest parts to a file of their own, and link it from CHANGELOG.md.',
  );
  process.exit(1);
}
console.log(
  `The release notes of the ${sections.length} versions of CHANGELOG.md fit in a GitHub release: the longest, ` +
    `${longest.heading}, has ${longest.length} of the ${LIMIT} characters.`,
);
