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
3. Install JavaScript dependencies from the repository root:

   ```sh
   pnpm install --frozen-lockfile
   ```

### Rust tools

1. Install [rustup](https://rustup.rs). The first `cargo` command in the repository installs the
   toolchain that `rust-toolchain.toml` pins.
2. Install the tools for Rust checks, mutation tests, and Git hooks:

   ```sh
   cargo install --locked cargo-nextest cargo-deny cargo-shear cargo-mutants prek
   ```

   Install `jq` as well. The workflow tests run the mutation job's report merge, which uses it.

3. The Rust init tests need `herdr-app` on `PATH`, at the version pinned by the `http:herdr-app`
   table in
   [foundation/layers/herdr/skeleton/merge/mise.toml](../foundation/layers/herdr/skeleton/merge/mise.toml).
   Run these commands in the repository root. They trust the mise file, install `herdr-app`, and
   add its folder to `PATH`, as CI does:

   ```sh
   (cd foundation/layers/herdr/skeleton/merge && mise trust && mise install http:herdr-app)
   export PATH="$(cd foundation/layers/herdr/skeleton/merge && mise where http:herdr-app)/herdr-app:$PATH"
   herdr-app --version
   ```

   Compare the output of `herdr-app --version` with the version in that file. The `export` line
   affects only the current shell, so run it again in a new shell. On macOS, mise skips this tool.
   Install the Herdr app with `curl -fsSL https://releases.herdr.dev/app/install.sh | sh` instead.
4. Install the Git hooks:

   ```sh
   prek install
   ```

## Workspace

- `crates/stomme-cli` is the `stomme` binary. `stomme check` checks the project in the current
  directory and prints each problem to stderr as `stomme: <path>: <message> [<rule>]`. It exits 1
  on any problem. Without `--base`, it compares recorded violations with `origin/<GITHUB_BASE_REF>`
  in a pull request and with `origin/main` otherwise; see
  [ADR 0010](./stomme/shared/adr/0010-recorded-violations.md). It also reports an added test skip,
  an added suppression, and a deleted test case against the target branch; see
  [the ratchet guide](./stomme/shared/ratchet.md). `stomme guides <dir>` writes every
  shared file and guide, plus `.sync-record.toml`, to `<dir>` for a consumer without a project.
  `stomme sync` also writes `docs/stomme/ocr-rules.json` and its rule texts in
  `docs/stomme/ocr-rules/` from the guides and the optional `.opencodereview/rule.json`, as
  [ADR 0017](./adr/0017-open-code-review.md) records.
  `stomme ocr-coverage <result-file>` reads one Open Code Review JSON result and exits 0 when every
  selected file was reviewed, 2 for a partial review, and 1 for a failed run or an unusable file.
  Run `stomme check` on this repository with `cargo run -q -p stomme -- check`.
  `stomme init` creates a project in the current directory, which must be empty apart from `.git`:

  ```sh
  stomme init --name <name> --language <rust|typescript> [--layers <layers>] [--roles <roles>]
  ```

  `--layers` and `--roles` take comma-separated lists. An invalid request writes nothing. A build
  that is not made from a release tag needs `STOMME_RELEASE_COMMIT` set to the commit of tag
  `v<version>`.
- `xtask` holds repository tasks, run as `cargo xtask <task>`.
- `cargo xtask release-gate --stomme <binary> --version <candidate> --commit <sha> <project-folder>`
  runs a candidate `stomme` binary against one project as its update would, moves the project's
  stomme workflow calls to that commit, and exits 1 only when an adopted project fails.
- `cargo xtask release-pin --stomme <binary> --version <candidate> --commit <sha> <empty-folder>`
  runs the candidate's `stomme init` in an empty folder and exits 1 unless the written sync and OCR
  workflows equal their common skeletons with `{{commit}}` and `{{version}}` replaced.
- `packages/style` is the `@sqve/stomme-ts-style` package in the pnpm workspace.
- `packages/imports` is the `@sqve/stomme-ts-imports` package, which reads the module table in
  `stomme.toml`.
- `packages/cli/tests/fixtures` holds the CLI fixtures, including the module table fixtures used by
  the imports package.
- `foundation/` holds the guides, ADRs, and manifests that the binary embeds and `stomme sync`
  writes to `docs/stomme/`.
- Maintain `foundation/shared/rules.md` by hand until the TypeScript CLI generates it. The Rust
  tests check that it agrees with the rule catalog.

## Check your work

Run every check before you open a pull request:

```sh
pnpm run check
```

The full check runs `pnpm run check:tools` for typos, Taplo formatting, and actionlint.
It then runs `pnpm run check:packages` for type checking, linting, formatting, building, and
testing in both packages. The tests include packed package tests on Node and Bun. Install
dependencies with `pnpm install --frozen-lockfile` before running the check.

`cargo xtask check` is still available for the Rust workspace. It runs rustfmt, cargo-deny,
cargo-shear, clippy, nextest, rustdoc, and `stomme check`, along with the repository tools and
package checks. Warnings fail clippy, the Rust tests, and rustdoc. Cargo builds use `--locked`.

The `ocr-smoke` step runs the pinned Open Code Review binary against a temporary Git repository.
It needs `pnpm install --frozen-lockfile` and runs no model. It proves that the repository rule
admits ordinary source and a Rust test, that the TypeScript consumer rule admits a TypeScript test,
and that the language rule takes precedence in both cases.

`cargo xtask check build` runs checks that compile code or need the JavaScript toolchain.
`cargo xtask check tidy` runs the remaining checks without that toolchain.

Fix problems with these commands:

| Problem | Command |
|---|---|
| Rust formatting | `cargo fmt --all` |
| TOML formatting | `taplo fmt` |
| Spelling | `typos --write-changes` |
| Unused dependencies | `cargo shear --fix` |
| Some clippy warnings | `cargo clippy --workspace --all-targets --fix` |
| TypeScript style | `pnpm --filter @sqve/stomme-ts-style run style:fix` |
| TypeScript formatting | `pnpm --filter @sqve/stomme-ts-style run format` |
| Import package style | `pnpm --filter @sqve/stomme-ts-imports run style:fix` |
| Import package formatting | `pnpm --filter @sqve/stomme-ts-imports run format` |

The pre-commit hook runs rustfmt, clippy, typos, and taplo, but only in check mode. Run the fix
commands yourself.

## Mutation testing

Mutation testing changes the code in small ways and reports each change that no test catches.
`cargo xtask mutation` runs [cargo-mutants](https://mutants.rs) and prints one JSON report on stdout
in the format Tau's `mutation_check` tool reads.

```sh
cargo xtask mutation changed main

cargo xtask mutation audit xtask/src/check.rs

cargo xtask mutation changed main --max-mutants 50

cargo xtask mutation changed main --shard 1/4
```

`.cargo/mutants.toml` leaves out test code and test helpers. A missed mutant is a survivor: add a
test that fails when that line changes. A mutant that times out is also a survivor, because no test
caught it in time. `changed` mode mutates the tracked files in the diff against the base and every
untracked source file that git does not ignore, so a file the diff does not show is still mutated.
It skips an untracked Rust source whose path is not valid UTF-8 and names it in a message, because
such a path cannot name a crate module.
The command exits 0 when every mutant is caught, 2 for survivors in changed mode, and 1 for an
error or an unmutated file. Each run gets its own folder,
`target/mutants/runs/run-<pid>`, which holds its `changes.diff`, its cargo-mutants output
`target/mutants/runs/run-<pid>/mutants.out` with its logs, and the build copies under its `tmp`.
The run removes its own folder when it ends, pass or fail, and keeps its cargo-mutants debug log at
`target/mutants/logs/run-<pid>.log`, which CI uploads. Before it starts, a run removes run folders
and logs older than 24 hours, each by its own modification time, so a killed run's leftovers do not
pile up and another run's fresh folder is kept. It also removes a leftover folder at its own path
without checking its age. Two local runs in one checkout therefore use separate folders and logs.
Each job runs nextest with a test-thread count that bounds the concurrent nextest tests across all
jobs; it does not bound total CPU use.

`cargo xtask mutation` also caps the memory of each mutant's test process, so a mutant that makes
a test allocate without end fails in seconds instead of taking the runner's memory until it is
lost. The command selects the `mutation` nextest profile, and its wrapper script
`xtask/scripts/cap-test-memory.sh` kills the test and every process it started when any of them uses
more than `MUTATION_TEST_MEMORY_BYTES`. The cap is per process and is half of the machine's memory
from `/proc/meminfo` divided by the job count, so a 16 GB runner with four jobs caps each process at
2 GiB. `cargo xtask mutation environment` prints the same profile and cap as `NAME=value` lines,
which the weekly audit appends to `$GITHUB_ENV` before it runs `cargo mutants` directly. The wrapper
measures resident memory, not the address space a process reserves: the package tooling that the
init tests run reserves far more than it uses, and a limit on that fails those tests. A normal test
run selects the default profile and is unchanged.

`--shard <index>/<count>` runs one shard of the mutants, with the index counting from 0. Every shard
of one run needs the same arguments and the same count. A shard runs a round-robin share of the
mutants, so one slow file does not lengthen a single shard.

## CI

`.github/workflows/ci.yml` runs on pull requests, on pushes to `main`, and weekly for the Rust
mutation audit.

- `Check` installs the repository tools and runs `pnpm run check:tools` on Linux.
- `Test (Linux)` sets up Bun and runs `pnpm run check:packages` on Linux.
- `Mutation (changed)` runs on pull requests. Four shard jobs run `cargo xtask mutation changed`
  against the pull request's base with `--shard <index>/4`, and upload their JSON report and
  cargo-mutants log. The job with that name merges the shard reports and lists all survivors in the
  job summary. Survivors pass the job; an error, an unmutated file, or a failed shard fails it.
- `Mutation audit` runs on the weekly schedule and on manual runs from `main`. It takes the
  `mutation` profile and the memory cap from `cargo xtask mutation environment`, runs
  `cargo mutants --workspace`, and uploads `mutants.out` as an artifact. Survivors and timeouts
  pass the job; other cargo-mutants failures fail it.

Both required jobs set up Node and pnpm with its cache, then run `pnpm install --frozen-lockfile`.
The mutation jobs also install with pnpm, because their nextest run includes
tests that need the pinned `ocr` binary.

Only runs on `main` save the Rust build cache. Renovate updates dependencies, actions, and the toolchain
every Monday, after a release is three days old. The six TypeScript style pins update together,
including major updates, without automerge. `tests/pins.test.ts` in the package checks the pins
for tools declared by Vite Plus.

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

## Package releases

For changes under `packages/style/src`, add a Changeset from the repository root with
`pnpm changeset`. Select `@sqve/stomme-ts-style`, choose the version bump, and describe the change.
Commit the generated file with the code. The Changeset workflow checks that source changes have one
with `pnpm changeset:check`.

The Package release workflow uses Changesets on `main`. It opens a version pull request with
`pnpm changeset:version`. Merging that pull request runs `pnpm run release`, which checks the
package before publishing. Do not publish from your local checkout.

The version pull request leaves the package's pin in `packages.toml` behind, because `stomme init`
installs the pinned version from npm, and npm has the new version only after the merge. The next
binary release moves the pin. Until then, the package version test accepts a pin that trails the
local version, never one ahead of it.

`@sqve/stomme-ts-imports` has no changeset. Its version equals the binary's, so the release pull
request that bumps the crate also bumps the package and its entry in `packages.toml`. The Package
release workflow publishes it once its version is missing on npm.

The first publish is the one exception to "Do not publish from your local checkout". npm trusted
publishing cannot create a new package. Someone with npm access publishes the first version by hand
from a commit on `main` where the package is public. Do not use the 0.2.1 release commit, because
the package is still private there. Then they add the `sQVe/stomme` trusted publisher for workflow
`package-release.yml` on npmjs.com. Until that first publish, the Package release run on `main`
fails at the publish step, because it cannot create the package.

## Binary releases

A `v<version>` tag builds `stomme` with cargo-dist and publishes a GitHub Release.
`tag-namespace = "v"` in `dist-workspace.toml` makes the Release workflow's tag-push filter require
a `v` prefix, so Changesets package tags such as `@sqve/stomme-ts-imports@0.2.5` do not start it.
`CHANGELOG.md` holds the release notes, and `packages.toml` records the npm package versions
compatible with that binary. A merged change to `.github/workflows/ocr-review.yml` or
`.github/workflows/sync-update.yml` is followed by a patch release, so a project can pin the release
commit instead of a `main` commit.

The release runs the gate jobs in `.github/workflows/release-gate.yml` before hosting. They run the
candidate binary against every adopted project's `main` and against `release/consumer/`. An adopted
project that fails stops the host job, so the GitHub Release is created only when every gate job
passes. A project without `stomme.toml` is reported without blocking the release. The gate also
checks the init pin: it runs the candidate binary's `stomme init` in an empty folder and fails
unless the written sync and OCR workflows pin the tag commit.

Install a published binary with mise:

```sh
mise use -g github:sQVe/stomme
```

Or install through cargo-binstall:

```sh
cargo binstall --git https://github.com/sQVe/stomme stomme
```

Do not create a tag, publish a release, or publish a package from your local checkout without
approval.
