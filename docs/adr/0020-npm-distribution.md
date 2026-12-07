# ADR 0020: Distribute the CLI as an npm package

**Date**: 2026-12-06\
**Status**: Accepted\
**Related**:
[ADR 0010 (Ship built JavaScript)](./0010-built-javascript.md),
[ADR 0012 (Release every package from one gated tag)](./0012-release-train.md),
[ADR 0016 (Pin the sync workflow by release commit)](./0016-pin-the-sync-workflow-by-release-commit.md)

## Context

Every project that uses stomme is a TypeScript project with a package manager and a lockfile. The
0.2.x CLI is a binary that a project installs with mise. That project then names its stomme
version in two places: the mise pin, and the `version` in `stomme.toml`. Renovate has to move
both, next to the npm packages it already moves, and the two can drift apart in one pull request.

The CLI needs more than its code. It writes the shared guides, creates projects from the starter
files, and checks a project's stomme packages against the versions of its release. The binary
embedded those files at build time. A package can hold them as files.

## Decision

stomme publishes the CLI to npm as `@sqve/stomme`, and a project adds it as a development
dependency with an exact version.

### One version source

- The installed `@sqve/stomme` version is the project's stomme version. No other file names it.
- The lockfile records the package and its dependencies, so every run of the project's full check
  uses the same CLI.
- Renovate updates the CLI through the same npm path as the other stomme packages.

### What the package holds

- The package ships JavaScript built by `tsc`, as [ADR 0010](./0010-built-javascript.md) decides
  for the other packages, so it runs on Node and Bun.
- The build copies `foundation/` and `packages.toml` beside the built code. The CLI reads them
  from there at run time, so an installed CLI needs no checkout and no network.
- The CLI run from source has no copy and reads the two from the repository. One rule decides:
  the folder that holds the code either holds a `foundation/` folder or it does not.
- The files stay plain files in the package. A reader can open the guide that a CLI version
  writes without running it.

### In the reusable workflows

- The sync and OCR workflows read the version from the `devDependencies` of the calling project's
  `package.json`. They refuse a missing version and a version that is not exact.
- They install that one package with npm, in a folder outside the checkout, and never install the
  project's dependencies. The project's package manager and its `.npmrc` play no part, so a change
  to either cannot change the CLI that the job runs.
- stomme's own OCR callers set the `workspace-cli` input. The job installs dependencies from the
  pull request's base commit and runs the CLI from that commit.

### Release

A package version reaches npm only through the release in
[ADR 0012](./0012-release-train.md), which tests the packed package before it publishes.

## Consequences

### Positive

- A project names its stomme version once, and one Renovate path moves it.
- A project needs no mise pin and no second tool to install stomme.
- The package manager's lockfile and cache serve stomme as they serve every other dependency.

### Negative

- stomme runs only where Node or Bun runs.
- A project that installs with a moving range would run a CLI its workflow pins do not name, so
  the dependency must be exact.
- The workflows install the CLI and its dependencies from npm on every run, without the project's
  lockfile, so the versions of the CLI's own dependencies can differ from the project's install.
- The build must copy the foundation, and a package built without the copy does not work outside
  the repository. The release gate runs the packed package to catch this.

## Alternatives considered

### Keep the binary on GitHub Releases

Build a binary per platform and let projects install it with mise. Rejected because the project
then names its stomme version in a second place, and stomme needs a build and a release path that
none of its other packages use.

### Install the CLI from the Git repository

Let a project depend on `github:sQVe/stomme` at a tag. Rejected because the repository holds no
built JavaScript, so every install would build the CLI, and Renovate would need a second
datasource for one package.

### Run the CLI from the project's installed dependencies

Let the reusable workflows run the project's own install and call `stomme` from `node_modules`.
Rejected because the OCR job holds the model token and a write token, and a dependency update
would then run its code next to both.

### Generate the foundation into the code

Turn each guide and starter file into a string constant at build time. Rejected because it adds a
generator and a generated module to keep in step, and the package would no longer hold the guides
as files a reader can open.
