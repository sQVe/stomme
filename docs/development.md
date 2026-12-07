# Development

## Set up

1. Install the [typos](https://github.com/crate-ci/typos) and [Taplo](https://taplo.tamasfe.dev/)
   command-line tools. CI installs their binaries with `taiki-e/install-action`.
   Install [mise](https://mise.jdx.dev), then install `actionlint` from the root pin. The pin
   builds `actionlint` from source at a fixed commit with the Go version pinned beside it. Run
   these commands in the repository root:

   ```sh
   mise trust
   mise install go
   mise install go:github.com/rhysd/actionlint/cmd/actionlint
   "$(mise which actionlint)" --version
   ```

   `pnpm run check:tools` runs the binary `mise which actionlint` names, so `PATH` order does not
   matter.

2. Install Node, pnpm, and Bun. Use the Node major and Bun version in
   [CI](../.github/workflows/ci.yml), and the pnpm version in
   [package.json](../package.json). The package's `engines` field sets the minimum Node and Bun
   versions. Bun is needed for the packed package tests, even when developing with Node.
   Install `jq` to run the workflow tests.
3. Install JavaScript dependencies from the repository root:

   ```sh
   pnpm install --frozen-lockfile
   ```

4. Install [prek](https://prek.j178.dev/) and run `prek install` to install the Git hooks.

## Workspace

- `packages/style` is the `@sqve/stomme-style` package in the pnpm workspace. It holds the
  `stomme-imports` plugin in `src/imports/`, which reads the module table in `stomme.toml`.
- `packages/cli` is the `stomme` CLI, published as `@sqve/stomme`. Its build copies `foundation/`
  and `packages.toml` into `dist/`, so the package holds them.
- `packages/cli/tests/fixtures` holds the CLI fixtures, including the module table fixtures used by
  the imports plugin.
- `packages/tasks` holds the repository tasks. It is private and never published. Run a task with
  `pnpm task <task>`, and run `pnpm task` alone to list the tasks.
- `foundation/` holds the shared guides, ADRs, manifests, and starter files. The
  [rules table](../foundation/shared/rules.md) is generated from the rule registry in
  `packages/cli/src/rule.ts`. After you change the registry, run `pnpm task rules`. It writes
  the table, its synced copy in `docs/stomme/`, and the hash of the copy in the sync record.

## Check your work

Run every check before you open a pull request:

```sh
pnpm run check
```

The full check runs `pnpm run check:tools` for typos, Taplo formatting, and actionlint.
It then runs `pnpm run check:packages` for type checking, linting, formatting, building, and
testing in each package. The tests include packed package tests on Node and Bun. Last, it runs
`pnpm run check:stomme`, which runs `stomme check` from `packages/cli` on the repository itself.
Install dependencies with `pnpm install --frozen-lockfile` before running the check.

Fix problems with these commands:

| Problem | Command |
|---|---|
| TOML formatting | `taplo fmt` |
| Spelling | `typos --write-changes` |
| TypeScript style | `pnpm --filter @sqve/stomme-style run style:fix` |
| TypeScript formatting | `pnpm --filter @sqve/stomme-style run format` |
| CLI style and formatting | `pnpm --filter @sqve/stomme run style:fix` |
| Repository task style and formatting | `pnpm --filter @sqve/stomme-tasks run style:fix` |
| Rules table that differs from the registry | `pnpm task rules` |

The pre-commit hook runs typos and checks TOML formatting.

## CI

[CI](../.github/workflows/ci.yml) runs on pull requests and pushes to `main`.

- `Check` runs `pnpm run check:tools` and `pnpm run check:stomme` on Linux.
- `Test (Linux)` sets up Bun and runs `pnpm run check:packages` on Linux.
- `review / OCR review` runs the [reusable OCR workflow](../.github/workflows/ocr-review.yml).
  The workflow reads the checked-in [OCR rules](./stomme/ocr-rules.json). stomme's callers set
  `workspace-cli`, so the job installs dependencies from the pull request's base commit and
  classifies the review result with the CLI from that commit.

The `Check` and `Test (Linux)` jobs set up Node and pnpm, then run `pnpm install --frozen-lockfile`.
Renovate updates dependencies and actions every Monday, after a release is three days old. The six
TypeScript style pins update together, including major updates, without automerge.
`tests/pins.test.ts` in the style package checks the pins for tools that Vite Plus declares.

The dependency audit workflow runs `pnpm audit --audit-level high` weekly. Dependency review
checks the dependencies each pull request adds or changes, including `pnpm-lock.yaml`.

### Review part of a pull request

Run the `Targeted OCR` workflow on the default branch. Pass a pull request number and either one
full commit SHA or an ancestor range in the form `FROM..TO`.

```sh
gh workflow run ocr-targeted.yml -f "pull-request=$number" -f "commits=$from..$to"
```

Set `number`, `from`, and `to` to the pull request number and commit SHAs before running the
command. For a single commit, set `commits` to its SHA. OCR compares that commit with its first
parent. For a merge commit, that comparison can include changes imported from the base branch.
An explicit range must start at or after the target's unique merge base. The end must be a
commit in the current PR. The comment links to the Actions run and lists the reviewed SHAs.

## Releases

[ADR 0012](./adr/0012-release-train.md) decides the release path. A package reaches npm only
through the Package release workflow.

### Changesets

Add a Changeset from the repository root with `pnpm changeset`.
Select `@sqve/stomme` for every release, because the release tag names the CLI version. Also
select `@sqve/stomme-style` if the release includes a new version of that package. Choose the
version bump for each selected package and describe the changes. Commit the generated file with
the code. The Changeset workflow checks changes under
`packages/style/src` with `pnpm changeset:check`.

The [Version packages workflow](../.github/workflows/version-packages.yml) uses Changesets on
`main`. It opens a version pull request with `pnpm changeset:version`. Merging that pull request
changes versions and changelogs, and publishes nothing.

### Release a version

1. In the version pull request, update the pin in `packages.toml` to match the new style version
   it sets. The CLI ships these pins and writes them into projects.
2. Merge the version pull request.
3. Push the tag `v<version>` on the merged commit, where the version is the one in
   `packages/cli/package.json`.

The [Package release workflow](../.github/workflows/package-release.yml) then runs four jobs:

- `Pack` packs the CLI and the other public packages whose versions npm lacks. It marks the
  tarballs to publish and writes the tag's commit into the CLI package as `release.json`.
- `Gate` runs `release-pin` to install the packed CLI outside the checkout and run its `stomme
  init` in an empty folder. Then `release-gate` installs the project's pinned dependencies, using
  a tarball when its package name and version match. It syncs the project and runs its full check.
  Last, it lints a module table fixture with the installed style's `lint` config and requires the
  `stomme-imports/module-boundaries` message for the fixture's forbidden import.
- `Check tagged commit` runs `pnpm run check` on the tagged commit.
- `Publish` waits for the gate and the repository check to pass. It publishes the tarballs whose
  versions npm lacks, the CLI last, then creates the GitHub Release.

A release that failed partway is run again from the same tag. It skips each version that npm has.
On a pull request, the workflow runs `Pack` and `Gate` for every public package and publishes
nothing.

Do not create a tag, publish a release, or publish a package from your local checkout without
approval.

### Publish a new package for the first time

npm trusted publishing works only for a package that exists on npm. The repository owner therefore
publishes the first version of each package that is new to npm by hand, once, from the tarball the
gate tested.

1. Push the release tag. `Publish` publishes the tarballs in order and fails on the first package
   that is new to npm. Go on only when `Pack`, `Gate` and `Check tagged commit` passed and
   `Publish` failed only because a package is new to npm. When any other job or package failed,
   publish nothing by hand: npm never replaces a published version.
2. Download the tarballs of that run with
   `gh run download <run> --repo sQVe/stomme --name tarballs --dir <folder>`.
3. For each new package, find its tarball in the `file` field of its entry in
   `<folder>/packages.json`, and publish it with `npm publish <folder>/<file> --access public`.
   When the CLI is new too, publish it last, as the workflow does.
4. On npmjs.com, add a trusted publisher to each new package for the repository `sQVe/stomme`, the
   workflow `package-release.yml` and the environment `release`.
5. Run the failed jobs of the run again. `Publish` skips each version that npm has and creates the
   GitHub Release.
6. When a new package replaces an old name, deprecate the old name after the GitHub Release
   exists, with a pointer to the new name:
   `npm deprecate <old name> 'Renamed to <new name>.'`.

### Run the gate locally

The three tasks publish nothing. `release-pack` builds the packages, so it replaces
`packages/cli/dist`. The gate installs the other dependencies of the new project from npm.

```sh
tarballs=$(mktemp -d)
project=$(mktemp -d)
commit=$(git rev-parse HEAD)

pnpm task release-pack --all --commit "$commit" "$tarballs"
pnpm task release-pin --tarballs "$tarballs" --commit "$commit" "$project"
pnpm task release-gate --tarballs "$tarballs" "$project"
```

With `--tag`, `release-pack` asks npm and packs the CLI and the other packages whose versions
npm lacks.
