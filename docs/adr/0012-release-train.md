# ADR 0012: Release every package from one gated tag

**Date**: 2026-11-16\
**Status**: Accepted\
**Related**:
[ADR 0016 (Pin the sync workflow by release commit)](./0016-pin-the-sync-workflow-by-release-commit.md),
[ADR 0020 (Distribute the CLI as an npm package)](./0020-npm-distribution.md)

## Context

A project installs the stomme CLI and declares the other stomme npm packages it uses. A release
must therefore carry the CLI and the compatible versions of those packages, and an incompatible
update must fail before a project adopts it.

npm never replaces a published version. A package that does not work after it is packed and
installed stays on npm under that version, so the test has to run before the publish, on the
files that will be published.

## Decision

A `v<version>` tag releases stomme, where the version is the version of the CLI package. One
workflow packs the packages, tests the packed files, publishes those files to npm, and creates
the GitHub Release.

### Versions

- Changesets sets the version of every package. A push to `main` opens or updates the version
  pull request. Merging it changes versions and changelogs, and publishes nothing.
- The release tag names the CLI version. The workflow refuses a tag that names another version.
- Release tags use `vX.Y.Z`, and each packed package must have a stable version.
- The workflow requires the tag's commit to be an ancestor of `main`.
- The tag's commit is the commit that a project's workflow calls pin, as
  [ADR 0016](./0016-pin-the-sync-workflow-by-release-commit.md) decides.
- A release publishes each public package whose version npm lacks. A package therefore reaches
  npm only with a CLI release, and a change to another package needs a new CLI version to be
  released.

### Compatibility record

`packages.toml` is the release's compatibility record. It names the other stomme npm packages and
pinned toolchain packages (such as `vite-plus`), with the version of each that a project selects at
that release. The record ships inside the CLI package, so a project's installed CLI version
identifies one tested package set. When a pinned package lives in this repository, its pin must
match the version in its `package.json`, and the repository tests check that match; `vite-plus`
must match the peer declared by `@sqve/stomme-style`. Before packing, the workflow requires the pin
of each package it will publish, except the CLI, to match that package's version.

### Release gate

The workflow packs the CLI and each other package whose version npm lacks. The gate runs even
when npm already has the CLI version. The gate and the publish step use the same files, so npm
gets the bytes that the gate tested.

- `release-pin` installs the packed CLI outside the workspace and runs its `stomme init` in an
  empty folder.
- In the new project, a packed package replaces the registry copy only when the name and version
  match. The project installs any other pinned version from npm. The gate also lints a fixture
  through the packed style's `lint` config and requires its forbidden import to fail the import
  rules.
- `release-gate` runs the release's `stomme sync` and the full check of the project
  `release-pin` creates. A failure stops the release before npm and before the GitHub Release.
- A pull request runs the same pack and gate steps for every public package and publishes
  nothing, so a change that breaks the packed CLI fails before a release.

### Publishing

- The repository's full check must pass on the tag's commit before publishing.
- The other packages are published before the CLI, because the CLI names their versions.
- npm is published before the GitHub Release is created, so the Release never names a version
  that cannot be installed.
- npm trusted publishing signs in the workflow. No long-lived npm token exists.
- A tag runs the workflow file of the tagged commit with the right to publish. The `Release
  tags` ruleset therefore lets only repository admins create, move or delete `v*` tags.
- `Publish` runs in the `release` environment, which only `v*` tags may deploy to, and npm trusts
  only that environment. A branch that edits the workflow therefore cannot publish.

### Retrying and rolling back

A partial publish is retried from the same tag. The retry skips each version that npm has and
never replaces a published version. A bad release is rolled back by pointing projects at the
previous version; published versions stay immutable.

## Consequences

### Positive

- The CLI, its guides, and the package record are released together.
- A project learns about an incompatible release before it reaches npm.
- The published files are the tested files.

### Negative

- A release waits for the gate to install and check a project.
- A package cannot be published alone. It waits for the next CLI release.
- The owner must push the tag after the version pull request merges.

## Alternatives considered

### Publish on every push to `main`

Let the merge of the version pull request publish, as Changesets does by default. Rejected because
nothing tests the packed package before npm has it, and the workflow pins need a tag whose commit
the release is built from.

### Pack again in the publish step

Let `changeset publish` or `pnpm publish` pack each package when it publishes. Rejected because
the published files would then differ from the files the gate tested.

### Publish without a gate

Publish packed packages straight to npm without testing a generated project first. Rejected because
a breaking change would reach adopted projects as a published version, and a project's full check
would fail only after updating.

### Replace a published version

Overwrite an already-published version after a broken release. Rejected because npm and GitHub
Releases treat versions as immutable, so consumers that already fetched it would keep different
bytes.
