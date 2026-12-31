# Development

## Set up

1. Use a Linux environment with Git, Bash, GNU core utilities, tar, and unzip. Install
   [mise](https://mise.jdx.dev) at or above the minimum in [mise.toml](../mise.toml) and put it on
   `PATH`.
2. Review [mise.toml](../mise.toml), then run this command from the repository root:

   ```sh
   sh scripts/setup-checks.sh
   ```

   mise installs Node, pnpm, Bun, typos, jq, prek, ShellCheck, and Go from the tool lockfile.
   It builds actionlint from the pinned commit with the pinned Go compiler. Bun runs the packed
   style tests, and jq runs in the workflow tests. The T3 worktree setup and CI use this same
   script.
3. Install Google Chrome or Chromium for the tests of the UI library. They look for `chromium` or
   `google-chrome` on the `PATH`. Set `CHROMIUM_PATH` for a browser elsewhere.
4. Run `mise exec -- prek install` if you want the Git hooks.

### Platforms and tool pins

- The full suite runs on Linux x64. The lockfile also records Linux arm64 and macOS artifacts.
- ShellCheck 0.9.0 needs Rosetta on Apple Silicon, and some workflow tests use GNU command options.
- A minimal Linux environment needs a loader and libraries compatible with the prebuilt tools.
- The checkout's mise configuration selects tools from `mise.toml`. Store personal tool pins in
  your usual global configuration. The installer checks that the active executables match the pins.
- When you change a tool pin, run
  `mise lock --platform linux-x64,linux-arm64,macos-x64,macos-arm64`. Commit `mise.toml` and
  `mise.lock` together.
- Keep the pnpm pin aligned with the workspace's `packageManager` fields.

## Workspace

- `packages/style` is the `@sqve/stomme-style` package in the pnpm workspace. It holds the
  `stomme-imports` plugin in `src/imports/`, which reads the module table in `stomme.toml`.
- `packages/cli` is the `stomme` CLI, published as `@sqve/stomme`. Its build copies `foundation/`
  and `packages.toml` into `dist/`, so the package ships them.
- `packages/cli/tests/fixtures` holds the CLI fixtures, including the module table fixtures for the
  imports plugin.
- `packages/ui-library` is the `@sqve/stomme-ui-library` package. Its tests install the packed
  package in the projects of `tests/project/`.
- `packages/tasks` holds the repository tasks. It is private and never published. Run a task with
  `pnpm task <task>`, or run `pnpm task` alone to list all tasks.
- `foundation/` holds the shared guides, ADRs, manifests, and starter files. The
  [rules table](../foundation/shared/rules.md) is generated from the rule registry in
  `packages/cli/src/rule/rule.ts`. After you change the registry, run `pnpm task rules`. It writes the
  table, its synced copy in `docs/stomme/`, and the hash of the copy in the sync record.

## Check your work

Run every check before you open a pull request:

```sh
sh scripts/install-check-tools.sh --dry-run-code && mise exec -- pnpm run check
```

`--dry-run-code` checks that every pinned tool in `mise.toml` is installed without installing
anything. It fails when a pin is missing.

### Full check stages

`pnpm run check` runs five stages in order:

1. `pnpm run check:tools`: runs typos and actionlint with ShellCheck. It resolves all three
   executables with `mise which`.
2. `pnpm run check:toml`: checks the format of every TOML file with Oxfmt.
3. `pnpm run check:knip`: runs Knip across the workspace to catch unused files, exports, and
   dependencies.
4. `pnpm run check:packages`: runs typechecking, linting, formatting, building, and tests in each
   package, including packed package tests on Node and Bun.
5. `pnpm run check:stomme`: runs the CLI in `packages/cli` (`stomme check`) on the repository root.
   Keep enough Git history to find the merge base with `origin/main`.

Run `pnpm task ocr-smoke` to check OCR file admission and rule precedence directly against the
pinned OCR CLI.

### Fix common failures

Run these commands in a shell with mise activated, or prefix them with `mise exec --`:

| Problem | Command |
|---|---|
| TOML formatting | `pnpm exec vp fmt '**/*.toml'` |
| Spelling | `typos --write-changes` |
| TypeScript style | `pnpm --filter @sqve/stomme-style run style:fix` |
| TypeScript formatting | `pnpm --filter @sqve/stomme-style run format` |
| CLI style and formatting | `pnpm --filter @sqve/stomme run style:fix` |
| Repository task style and formatting | `pnpm --filter @sqve/stomme-tasks run style:fix` |
| UI library style and formatting | `pnpm --filter @sqve/stomme-ui-library run style:fix` |
| Rules table that differs from the registry | `pnpm task rules` |

The pre-commit hook runs typos and checks TOML formatting.

## CI

### Pull request and main checks

[CI](../.github/workflows/ci.yml) runs on pull requests and pushes to `main`. Both jobs in `ci.yml`
install the pinned tools and workspace dependencies with `sh scripts/setup-checks.sh`, using the
same lockfiles as local development.

- `Check` runs `pnpm run check:tools`, `pnpm run check:toml`, `pnpm run check:knip`, and
  `pnpm run check:stomme` on Linux.
- `Test (Linux)` runs `pnpm run check:packages` on Linux, including packed tests on Node and Bun.
- `review / OCR review` runs the [reusable OCR workflow](../.github/workflows/ocr-review.yml). It
  reads the checked-in [OCR rules](./stomme/ocr-rules.json). stomme's callers set `workspace-cli`,
  so the job installs dependencies from the pull request's base commit and classifies the result
  with that commit's CLI.

### Dependency updates and audits

- The tagged release check uses the same tool and workspace lockfiles.
- Renovate updates dependencies and actions every Monday after a release is three days old. The
  five TypeScript style pins update together, including major updates, without automerge.
  `tests/pins.test.ts` in the style package checks the pins that Vite Plus declares.
- The dependency audit workflow runs `pnpm audit --audit-level high` weekly.
- Dependency review checks the dependencies each pull request adds or changes, including
  `pnpm-lock.yaml`.

### Review part of a pull request

Run the `Targeted OCR` workflow on the default branch. Pass a pull request number and either one
full commit SHA or an ancestor range in the form `FROM..TO`:

```sh
gh workflow run ocr-targeted.yml -f "pull-request=$number" -f "commits=$from..$to"
```

Set `number`, `from`, and `to` to the pull request number and commit SHAs before you run the
command.

- For a single commit, pass its SHA instead of a range: `-f "commits=$sha"`. OCR compares that
  commit with its first parent. For a merge commit, that comparison can include changes imported
  from the base branch.
- An explicit range must start at or after the target's unique merge base. The end must be a commit
  in the current PR.
- The comment links to the Actions run and lists the reviewed SHAs.

## Releases

[ADR 0012](./adr/0012-release-train.md) decides the release path. A package reaches npm only
through the Package release workflow.

Do not create a tag, publish a release, or publish a package from your local checkout without
approval.

### Add a changeset

1. Run `pnpm changeset` from the repository root.
2. Select `@sqve/stomme` for every release, because the release tag names the CLI version. Also
   select `@sqve/stomme-style` or `@sqve/stomme-ui-library` if the release includes a new version of
   that package.
3. Choose the version bump for each selected package and describe the changes.
4. Commit the generated file with the code.

The Changeset workflow checks changes under `packages/style/src` and `packages/ui-library/src` with
`pnpm changeset:check`.

The [Version packages workflow](../.github/workflows/version-packages.yml) runs Changesets on
`main`. It opens a version pull request with `pnpm changeset:version`. Merging that pull request
updates versions, local package pins in `packages.toml`, and changelogs, and publishes nothing.

### Release a version

1. Merge the version pull request.
2. Push the tag `v<version>` on the merged commit, where `<version>` is the version in
   `packages/cli/package.json`.

The [Package release workflow](../.github/workflows/package-release.yml) then runs four jobs:

- `Pack`: packs the CLI and the other public packages whose versions npm lacks. It marks the
  tarballs to publish and writes the tag's commit into the CLI package as `release.json`.
- `Gate`: runs `release-pin` to install the packed CLI outside the checkout and run its
  `stomme init` in an empty folder. Next, `release-gate` installs the project's pinned
  dependencies, using a tarball when its package name and version match. It syncs the project and
  runs its full check. Last, it lints a module table fixture with the installed style's `lint`
  config and requires the `stomme-imports/module-boundaries` message for the fixture's forbidden
  import. When the UI library is packed, it checks an example with it in a browser.
- `Check tagged commit`: runs `pnpm run check` on the tagged commit.
- `Publish`: waits for `Gate` and `Check tagged commit` to pass. It publishes the tarballs whose
  versions npm lacks, with the CLI last, then creates the GitHub Release.

If a release fails partway, re-run it from the same tag. The workflow skips each version that npm
already has. On a pull request, the workflow runs `Pack` and `Gate` for every public package and
publishes nothing.

### Publish a new package for the first time

npm trusted publishing works only for a package that already exists on npm. The repository owner
therefore publishes the first version of each new package by hand, once, from the tarball the gate
tested.

1. Push the release tag. `Publish` publishes the tarballs in order and fails on the first package
   that is new to npm. Continue only when `Pack`, `Gate`, and `Check tagged commit` passed and
   `Publish` failed only because a package is new to npm. When any other job or package failed,
   publish nothing by hand: npm never replaces a published version.
2. Download the tarballs of that run:

   ```sh
   gh run download <run> --repo sQVe/stomme --name tarballs --dir <folder>
   ```

3. For each new package, find its tarball in the `file` field of its entry in
   `<folder>/packages.json`. Publish it with `npm publish <folder>/<file> --access public`. When
   the CLI is new too, publish it last, as the workflow does.
4. Run the failed jobs of the run again. `Publish` skips each version that npm has and creates the
   GitHub Release.
5. When a new package replaces an old name, deprecate the old name after the GitHub Release exists,
   with a pointer to the new name:

   ```sh
   npm deprecate <old name> 'Renamed to <new name>.'
   ```
6. Just before you push the release tag of each new package's next version, add a trusted publisher
   to the package on npmjs.com for the repository `sQVe/stomme`, the workflow `package-release.yml`,
   and the environment `release`. A new trusted publisher expires unless it publishes a version within
   two days.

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

With `--tag`, `release-pack` asks npm and packs the CLI and the other packages whose versions npm
lacks.
