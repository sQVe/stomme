# ADR 0003: Toolchain and quality gates

**Date**: 2026-11-13\
**Status**: Accepted

## Context

stomme's own code is TypeScript, in a pnpm workspace of packages. The repository also holds TOML
files, Markdown, and GitHub workflows that no package owns. Formatting, linting, tests, and
dependency checks must give the same result on every machine and in CI.

stomme ships under MIT, so every dependency must have a compatible license.

## Decision

stomme pins its tools, runs one full check through pnpm, and checks its dependencies in CI.

### Toolchain

- `pnpm-lock.yaml` records the workspace dependencies. `mise.toml` pins the contributor
  tools, and `mise.lock` records their release artifacts. `packageManager` names the same pnpm
  version for package manager resolution.
- Each package lints, formats, typechecks, builds, and tests itself as
  [ADR 0007](./0007-toolchain.md) describes.
- mise builds actionlint from its pinned source revision with the pinned Go compiler.

### The full check

- `pnpm run check` is the full repository check. It runs typos, actionlint, the TOML format
  check, Knip, each package's `check` script, and `stomme check` on the repository itself. The
  checks of the published packages include packed package tests on Node and Bun.
- `stomme check` runs from the source in `packages/cli`, so the repository is checked by the code
  in the same commit.
- A lint warning fails a package's check.
- Oxfmt formats every TOML file. The root installs it through the same Vite Plus version as the
  packages.
- The tools check runs the typos and actionlint executables that `mise which` resolves from the
  root `mise.toml`. It passes the resolved ShellCheck executable to actionlint.
- The check changes no tracked files, but may rebuild ignored package output. Dependency
  installation stays separate so checks cannot silently change the lockfile.
- prek runs the typos and TOML format checks before commits, without changing files.
- CI keeps jobs named `Check` and `Test (Linux)` so branch rules can require them. `Check` runs
  `pnpm run check:tools`, `pnpm run check:toml`, `pnpm run check:knip`, and
  `pnpm run check:stomme`, and `Test (Linux)` runs `pnpm run check:packages`. Both jobs
  and the tagged release check use the same tool and workspace lockfiles as local development.

### Dependencies

- stomme never depends on a package with a GPL license. No tool checks licenses, so the author of
  a change checks the license of each dependency the change adds.
- ShellCheck is a standalone contributor executable. mise installs it for actionlint's workflow
  shell diagnostics.
- Dependency review checks the dependencies a pull request adds or changes, including the pnpm
  lockfile. A scheduled pnpm audit checks every installed package, so advisories published after
  a merge also fail.
- Renovate groups all five Vite Plus style toolchain pins, including major updates, without
  automerge. The style package's pin test guards their agreement with Vite Plus.

## Consequences

### Positive

- Developers and CI run the same tools and the same check.
- Advisories are checked before code ships and again after it ships.
- Hooks catch spelling and TOML formatting failures before a commit.

### Negative

- License review depends on the author and the reviewer of each change.
- Hooks add time, and the check tools need installation.

## Alternatives considered

### The first actionlint on PATH

Run whichever `actionlint` PATH finds first. Rejected because the pin, not PATH order, decides the
version, so a machine with an older binary would run a different check. The step does not install
the pin itself: the check installs nothing, and a missing pin fails with the commands that install
it.

### No advisory checks

Rely on review alone. Rejected because advisories for transitive dependencies are easy to miss,
and new ones appear after a merge.
