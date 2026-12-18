import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// reflect-metadata is the application's to load, before its controllers: the library reads the design types through
// the Reflect API when it is there, and the startup check of the parameters says what to do when it is not
// (test/unit/param-checks.spec.ts). The library never refers to it: naming.spec.ts checks every import of src/, and
// scripts/check-builds.mjs that no entry of the builds loads it.
describe('reflect-metadata', () => {
  const root = join(__dirname, '..', '..');

  it('is an optional peer dependency', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

    expect(manifest.dependencies?.['reflect-metadata']).toBeUndefined();
    expect(manifest.peerDependencies['reflect-metadata']).toBe('^0.2.2');
    expect(manifest.peerDependenciesMeta['reflect-metadata']).toEqual({ optional: true });
  });
});
