# Contributing

This is a maintained fork of [typestack/routing-controllers](https://github.com/typestack/routing-controllers),
published on npm as `@kken94/routing-controllers`. Everyone who takes part follows the
[code of conduct](CODE_OF_CONDUCT.md).

## Issues

- Search the open and closed issues first.
- Use the issue forms: a bug report needs the version, the driver, the environment and a minimal reproduction.
- Report security vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## Branches

- `develop` takes the pull requests.
- `main` is the release branch. It moves to the commit of a release, and every release tag `v<version>` points to one of
  its commits. The links of the README point to `main`, so they show the files of the latest release.
- When only the documentation has changed since a release, `main` moves to `develop` without a new version, so that a
  correction reaches the readers. `git diff --stat v<version> develop -- src package.json` must print nothing. Then the
  commands of step 2 of [Releasing](#releasing) are enough: without a tag, CD publishes nothing.

## Pull requests

1. For anything bigger than a small fix, open an issue first to agree on the approach.
2. Fork the repository and branch from `develop`.
3. Use the Node.js version in `.nvmrc` (`nvm use`), then run `npm ci`. The range is in `devEngines`, and npm 11 stops on
   any other version: lint-staged needs Node.js 22.22.1 and ESLint does not support 23. TypeScript stays at `~6.0.3`,
   the newest that typescript-eslint 8 and ts-jest 29 support. Its `prepare` script installs two git hooks: the
   pre-commit hook runs secretlint, Prettier and ESLint on the staged files, and the commit-msg hook checks the message
   with commitlint, which expects a [Conventional Commit](https://www.conventionalcommits.org/).
4. Make the change with its tests. A bug fix comes with a test that fails without the fix.
5. Run the checks of the repository, which also build the package and check its entry points:

   ```bash
   npm run verify
   ```

   The tests in `test/functional` start real servers on free ports, and run on both drivers unless the scenario belongs
   to one framework. Put the tests of the OpenAPI entry in `test/openapi`, and the checks of the public types in
   `test/types`. The tests connect only within the machine, so a test cannot depend on a service outside it. Jest runs
   the tests in a random order and prints its seed: `npm test -- --seed=<seed>` runs them again in the same order. They
   run in the America/St_Johns time zone unless `TZ` names another one.

6. Open the pull request against `develop`. Its title becomes the commit message, so write it as a Conventional Commit,
   for example `fix: answer 400 when a required header is missing`. CI checks it with commitlint.

### What the checks expect

- **Documents.** `npm run check:documents` follows every link to a file of the repository, and its heading. It holds
  README.md to 300 lines and 20,000 characters, a guide to 600 lines, and a table to three columns and cells of 120
  characters. A new guide needs a row in the table of the README. A guide of docs/ is never renamed: the other two
  packages link to it.
- **Examples.** `npm run check:package` compiles every `typescript` code block of README.md, MIGRATION.md and docs/
  against the build, with `experimentalDecorators`, which the decorators of this package need.
  `scripts/example-settings.mjs` declares the names the examples share, such as `UserController` and `posts`. A block
  that cannot compile on its own, such as an action shown without its controller class, gets the comment
  `<!-- not compiled: <reason> -->` just before it. The recipes of docs/recipes.md run in
  `test/functional/recipes.spec.ts`, as they are written there, and other examples in `document-examples.spec.ts`.
- **Shared scripts.** `scripts/documents.mjs`, `check-documents.mjs` and `check-examples.mjs` are the same in
  class-transformer, class-validator and routing-controllers: change them in the three.
- **Size budget.** `scripts/check-builds.mjs` holds the budget of the tarball. A change that needs more raises the
  number in the same pull request, and says why. The script also lists the entries of `exports` one by one, and fails
  when package.json has an entry that its checks do not cover.
- **Packing.** `scripts/pack.mjs` packs the tarball that CD publishes, and the package checks and the clean install of
  CI pack theirs with it. It leaves out of the packed package.json the scripts that npm runs when it installs a package,
  such as `prepare`, which installs the git hooks of this repository: npm warns the users of a package that has them,
  unless their allowScripts covers them. The package checks install the tarball in a new project with
  `--strict-allow-scripts`, which fails on any.
- **Documentation comments.** Every export, and every member of an exported class, interface or object, has a TSDoc
  comment. `npm run docs` builds the API reference of the four entries with TypeDoc into `api-docs/`, which git ignores,
  and fails on any warning, such as a missing comment, a link to a name that does not exist, or a public type that uses
  a type the package does not export.
- **Code size and names.** ESLint caps a file at 400 lines and a function at 50, blank lines and comments aside; the
  tests are exempt. The specs directly in `test/` check the project itself: the names and folders of the files
  (`naming.spec.ts`), and that no module of `src/` imports itself through others (`import-cycles.spec.ts`).
- **Unused code.** Knip fails on files, exports and dependencies that nothing uses.
- **Dependencies.** A new dependency of the package needs a license that `scripts/check-licenses.mjs` accepts. Every
  action in `.github/workflows` is pinned to a full commit SHA, with its version in a comment.
- **Peer dependencies.** Each peer range is a caret on a full version, such as `^3.3.1`, or one for each major version,
  the oldest first, such as `^15.7.2 || ^16.0.0`, and starts above the known security advisories of its package: when a
  release fixes one, the floor moves to it. `scripts/peer-floors.mjs` reads these lowest versions from package.json, and
  CI type-checks and tests the package with them, and audits them. The devDependencies have the latest major version.
- **Release notes.** CD writes the notes of the GitHub release from the section of the version in CHANGELOG.md and the
  link definitions of the file, and GitHub refuses release notes over 125,000 characters. `scripts/check-changelog.mjs`
  fails when a section would be longer: a long text, such as the migration guide in MIGRATION.md, goes to a file of its
  own, which the section links.
- **OpenAPI documents.** The tests of the OpenAPI entry check each generated document against the JSON Schema of OpenAPI
  3.1, with `@seriousme/openapi-schema-validator`, and check that its references resolve (`test/utilities/openapi.ts`);
  `test/openapi/fixtures/spec.json` holds a whole expected document. A linter such as Spectral is not used: its rules
  check the style of an API, such as descriptions, tags and operation ids, which the application chooses, while the
  generator has to write a document that is valid, which the schema checks.

Besides `npm run verify`, CI runs:

- the tests on Node.js 22.12.0, the oldest version the package supports, and on the newest 22, 24 and 26, and once more
  in UTC;
- the type checks and the tests with the lowest version of each peer dependency, and `npm audit` on these versions;
- `npm audit --omit=dev --audit-level=high` and `npm audit signatures`, also every Monday, so that a new advisory
  against a dependency or a peer floor shows even in a quiet week;
- a clean install of the packed package in an empty project, with its peer dependencies, which compiles the examples of
  the documents and imports every entry with TypeScript 5.6.3, 6.0 and 7, and loads every entry with `import` and
  `require` and creates a server with each driver on Node.js 22.12.0, Bun and Deno (`scripts/create-consumer.mjs` writes
  that project);
- actionlint and zizmor on the files of `.github/workflows`.

`npm run test:mutation` runs Stryker, which changes the code of `src/` one small step at a time and lists the changes
that no test catches. It is much slower than the other checks, so it is not part of `npm run verify`: GitHub Actions
runs it every month, and on demand, in eight parts, and keeps their reports.

## Releasing

The maintainer releases from `main`, with a tag signed by an SSH key that the GitHub account owning the repository lists
as a signing key. CD has no npm token: npm trusts the file `.github/workflows/continuous-deployment-workflow.yml` and
its environment `npm` (trusted publishing). Renaming the file or the environment needs a new trusted publisher on
npmjs.com.

To sign, add the SSH key to the GitHub account as a signing key, in Settings, SSH and GPG keys, and tell git to sign
with it in the clone:

```bash
git config gpg.format ssh
git config user.signingkey ~/.ssh/<key>.pub
```

1. On `develop`, in a pull request, set the version with `npm version <version> --no-git-tag-version`, and turn
   `## [Unreleased]` of CHANGELOG.md into `## [<version>][v<version>] - <YYYY-MM-DD>`, with the link of the version at
   the end of the file and a new, empty `## [Unreleased]` above it. The heading must end with the date of the release:
   CD stops otherwise.
2. After the merge, bring `main` to the release commit with a fast-forward, and wait for CI to pass on it:

   ```bash
   git switch main
   git merge --ff-only develop
   git push origin main
   ```

3. Sign a tag of that commit and push the tag:

   ```bash
   git tag -s v<version> -m v<version>
   git push origin v<version>
   ```

4. CD checks that an SSH signing key of the GitHub account owning the repository signed the tag, that the tag matches
   the version of `package.json`, that the commit is on `main` and that CHANGELOG.md dates the version; then it runs
   `npm audit signatures`, `npm audit --omit=dev --audit-level=high` and `npm run verify`. It packs the package with
   `scripts/pack.mjs`, publishes the tarball on npm with provenance (dist-tag `latest`, or `next` for a prerelease), and
   then publishes the GitHub release with the notes of the version, the tarball, its SBOM in CycloneDX format and
   `SHA256SUMS`.
5. Check the provenance with `npm view @kken94/routing-controllers@<version> dist.attestations`, and the dist-tags with
   `npm view @kken94/routing-controllers dist-tags`.

Two GitHub settings keep a release as it was published. A ruleset on the tags `v*` refuses to move a tag or to
force-push one, and lets a tag be deleted, for the case below. Releases are immutable: once a release is published, its
tag can be neither moved nor deleted, its assets cannot change, and if the release is deleted no release can use its tag
again; only its title and its notes can still change. A release with a mistake is fixed by the next version.

When a run fails:

- A tag is never moved or reused, but for a tag that CD refused for its signature, before anything else ran: delete it,
  locally and on GitHub with `git push origin :refs/tags/v<version>`, and sign the same commit again.
- If CD fails after that check and before it publishes the version on npm, nothing was published. Re-run the failed jobs
  when the cause is outside the repository, such as the network; else fix it on `develop` and release the next version.
- If the job that publishes on npm fails, re-run the failed jobs: when npm received the version, the job finds it there,
  with the same tarball, and goes on.
- If only the GitHub release fails, delete the partial draft, if there is one, and re-run the failed job.

## License

Contributions are released under the [MIT License](LICENSE) of the project.
