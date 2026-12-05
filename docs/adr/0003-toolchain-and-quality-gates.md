# ADR 0003: Toolchain and quality gates

**Date**: 2026-11-13\
**Status**: Accepted

## Context

stomme needs consistent formatting, linting, testing, and license checks before application code
is added. The source project ruta provides a Rust workspace with these checks. Reusing that base
keeps the development workflow familiar without carrying over its application-specific tooling.

stomme ships under MIT, so every dependency must have a compatible license.

## Decision

stomme pins a stable Rust toolchain, uses default rustfmt settings and selected clippy lints,
checks dependencies with cargo-deny, and runs mutation testing as advice.

### Toolchain and formatting

- `rust-toolchain.toml` pins one stable release with clippy and rustfmt for developers and CI.
- Every crate uses edition 2024 and shared workspace lints.
- rustfmt uses its default widths. Review checks blank lines between logical steps.

### Linting

- Clippy's `all` group warns and `correctness` denies. Add individual lints as needed, not whole
  pedantic, nursery, or restriction groups.
- Unsafe code is denied. CI fails on warnings.
- A suppression uses `#[expect(lint, reason = "...")]` on the smallest item that needs it.
- Use `#[allow(lint, reason = "...")]` only when the lint fires in some builds but not others.

### Dependencies and hooks

- cargo-deny checks licenses, advisories, sources, and duplicate crates. It allows licenses
  compatible with an MIT tool and rejects GPL.
- prek runs formatting and lint checks before commits, without changing files.
- `pnpm run check` is the full repository check. It runs typos, Taplo, actionlint, and the style
  and imports package checks. The package checks include packed package tests on Node and Bun.
- `cargo xtask check` remains available for rustfmt, typos, taplo, actionlint, cargo-deny,
  cargo-shear, clippy, nextest, rustdoc, and `stomme check` on the repository. It also runs
  `ts-typecheck`, `ts-style`, `ts-format`, `ts-build`, and `ts-test`, including packed package tests
  on Node and Bun. It reports all failed steps, rather than stopping at the first.
- Both checks run the actionlint that `mise which actionlint` resolves from the root `mise.toml`.
- The check changes no tracked files, but may rebuild ignored package output. Dependency
  installation stays separate so checks cannot silently change the lockfile.
- All package steps belong to `Build`, which includes checks that compile code or need the
  JavaScript toolchain. This keeps `Tidy` independent of Node, pnpm, and Bun.
- Renovate groups all six Vite Plus style toolchain pins, including major updates, without
  automerge. The package's pin test guards their agreement with Vite Plus.
- Cargo builds use the lockfile. Build warnings fail the check.
- CI keeps jobs named `Check` and `Test (Linux)` so branch rules can require them. `Check` runs
  `pnpm run check:tools`, and `Test (Linux)` runs `pnpm run check:packages`. Both install
  dependencies with the frozen lockfile. The mutation jobs use the Rust toolchain.
- Dependency review checks the dependencies a pull request adds or changes, including the pnpm
  lockfile. A scheduled pnpm audit checks every installed package, so advisories published after
  a merge also fail.

### Mutation testing

- cargo-mutants mutates workspace code. `.cargo/mutants.toml` excludes test code and test helpers,
  with a reason for each exclusion.
- CI mutates each pull request's diff. Scheduled and manual runs on `main` audit the workspace.
- Survivors are advice, because equivalent mutants cannot be caught by tests. Errors, unmutated
  files, and a failing baseline fail the job.
- Each mutation run owns `target/mutants/runs/run-<pid>` for its diff, scratch copies, and
  cargo-mutants output, and keeps its debug log at `target/mutants/logs/run-<pid>.log`. Local
  workers run mutation in parallel in one checkout, so a second run is allowed instead of refused;
  refusing it and naming the holder was rejected. A run removes its own folder when it ends and
  removes run folders and logs older than 24 hours, each by its own modification time. It also
  removes a leftover folder at its own path without checking its age. The age rule is retention,
  not proof that a run has stopped, so a killed run's leftovers do not pile up.

## Consequences

### Positive

- Developers and CI use the same compiler and checks.
- License and advisory problems are checked before code ships.
- Hooks catch formatting and lint failures before a commit.
- Mutation reports show code that tests may not defend.

### Negative

- The toolchain pin needs updates when Rust changes.
- Selected lints leave some style rules to review.
- A new dependency license needs review before the check can pass.
- Hooks and mutation runs add time, and the check tools need installation.
- Survivors can remain unfixed because they do not fail CI.

## Alternatives considered

### A floating stable toolchain

Build with whichever stable release is installed. Rejected because compiler and lint changes can
make the same code pass on one machine and fail on another.

### Loosened rustfmt widths

Change line-breaking widths to force shorter lines. Rejected because default formatting is
familiar and avoids another policy to maintain.

### The whole clippy pedantic group

Enable every pedantic lint and suppress unwanted ones. Rejected because individual lints make
the chosen rules explicit without adding unrelated restrictions.

### The first actionlint on PATH

Run whichever `actionlint` PATH finds first. Rejected because the pin, not PATH order, decides the
version, so a machine with an older binary would run a different check. The step does not install
the pin itself: the check installs nothing, and a missing pin fails with the commands that install
it.

### Survivors fail CI

Reject every surviving mutant. Rejected because equivalent mutants would require exclusions or
tests written only to satisfy mutation tooling.

### No license and advisory checks

Rely on review alone. Rejected because transitive dependency licenses and advisories are easy to
miss.
