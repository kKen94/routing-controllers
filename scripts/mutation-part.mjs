// mutation-part.mjs <part> <parts>: prints the files of src/ for the --mutate option of Stryker in one part of a run
// that several jobs share. The largest file goes first, and each one to the part that has the least so far, so that the
// parts take about the same time. This file is the same in class-transformer, class-validator and routing-controllers.
import { globSync, statSync } from 'node:fs';
import config from '../stryker.config.mjs';

const [part = 0, parts = 0] = process.argv.slice(2).map(Number);
if (!Number.isInteger(parts) || !Number.isInteger(part) || part < 1 || part > parts) {
  throw new RangeError('Give the number of the part, from 1, and how many parts there are.');
}

const left = new Set(globSync(config.mutate.filter(pattern => !pattern.startsWith('!'))));
for (const pattern of config.mutate.filter(pattern => pattern.startsWith('!'))) {
  for (const path of globSync(pattern.slice(1))) left.delete(path);
}
const files = [...left].map(path => ({ path, size: statSync(path).size }));
files.sort((a, b) => b.size - a.size || a.path.localeCompare(b.path, 'en'));

const loads = Array.from({ length: parts }, () => ({ size: 0, paths: /** @type {string[]} */ ([]) }));
for (const { path, size } of files) {
  const lightest = loads.reduce((least, load) => (load.size < least.size ? load : least));
  lightest.size += size;
  lightest.paths.push(path);
}
console.log(loads[part - 1]?.paths.join(','));
