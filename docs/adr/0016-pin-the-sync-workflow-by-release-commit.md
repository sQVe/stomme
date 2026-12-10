# ADR 0016: Pin the sync workflow by release commit

**Date**: 2026-11-23\
**Status**: Accepted\
**Related**:
[ADR 0012 (Release every package from one gated tag)](./0012-release-train.md),
[ADR 0014 (Compose new projects from owned starter files)](./0014-starter-files.md),
[ADR 0020 (Distribute the CLI as an npm package)](./0020-npm-distribution.md)

## Context

Before this decision, projects called stomme's reusable sync and OCR workflows by release tag
(`@v<version>`). The sync workflow runs `stomme sync` with an app token and pushes commits to the
project. The OCR workflow reviews pull requests with the model token.

A tag is a moving name. Anyone who can push a tag in stomme, or a compromised account, can point a
release tag at different code. Every project would then run that code on its next sync or review,
while its own workflow file showed no change.

`stomme sync` writes shared rules and guides into the project. It must not rewrite the workflows
that call it, or every sync would modify files the project owns.

## Decision

Both workflow calls are pinned to the release tag's 40-hex commit SHA, with the version as a
trailing comment: `uses: sQVe/stomme/.github/workflows/sync-update.yml@<commit> # v<version>` and
`uses: sQVe/stomme/.github/workflows/ocr-review.yml@<commit> # v<version>`.

### Where the commit comes from

`stomme init` writes both calls. The CLI reads the release commit from `release.json` in its
package (`{ "commit": "<40-hex commit>" }`). Keeping the commit as data beside the code avoids a
build step that rewrites source files.

The release workflow writes `release.json` while packing the CLI and removes it afterwards, so a
checkout has none. It resolves the release tag to its commit (including annotated tags) and refuses
a tag that does not match the CLI version.

When `release.json` is absent, such as in a source checkout, the CLI reads `STOMME_RELEASE_COMMIT`.
A release package's `release.json` always wins over the environment variable. `stomme init` refuses
to run without either value, so it never writes a broken pin.

### Keeping the pin current

The shared Renovate preset matches both tag calls and commit-with-comment calls for both reusable
workflows. It rewrites tag calls to the pinned commit form. One manager covers both workflows and
records the workflow name as `depType`, so a consumer can target one workflow with `matchDepTypes`.
It matches only the unquoted `uses:` form that `stomme init` writes, because Renovate's replacement
template cannot preserve surrounding quotes. The preset resolves commits through the
`github-releases` datasource so versions keep their `v` prefix, and `pinDigests` adds commits to
unpinned tag calls.

The preset groups both workflow calls with `@sqve/stomme` in one `stomme` group. One pull request
updates the package and both workflow commits together.

### Between two releases

A project pins only a release commit whose `# v<version>` comment matches its installed
`@sqve/stomme` version. A project never pins a `main` commit, because `main` skips the release gate
and would run a workflow against a mismatched CLI version.

`stomme check` checks this format with rule `workflow-pin`, verifying the 40-hex commit SHA syntax
and matching `# v<version>` comment without resolving the Git tag. The check reads no
configuration, so it runs even when `stomme.toml` is invalid.

### The release gate

`release-pin` installs the packed CLI outside the workspace and runs its `stomme init` in an
empty folder, with `STOMME_RELEASE_COMMIT` removed from the environment. It requires each workflow
to equal its common skeleton with `{{commit}}` and `{{version}}` replaced. A package that holds the
wrong commit or none, or writes any other difference, fails before npm has it.

`release-gate` uses the project that `release-pin` creates. Its workflow calls already pin the
release commit.

## Consequences

### Positive

- A project runs the code of the commit it reviewed, not whatever the tag names later.
- The comment keeps the version readable in each workflow file.
- The preset keeps each pin current for the unquoted `uses:` form on the project's next stomme
  update, so that form needs no hand edit.

### Negative

- The commit SHA is not readable as a version, so the trailing version comment must stay next to it.
- A hand-written workflow must look up the release commit from its tag instead of copying a fixed
  SHA from docs.
- A CLI packed outside a release has no `release.json`, so callers must set
  `STOMME_RELEASE_COMMIT` or `stomme init` refuses.
- A workflow fix requires a release before projects can adopt it.

## Alternatives considered

### Pin by tag

Keep `@v<version>` and rely on the tag. Rejected because the tag can move after a project reviewed
it, without changing the project's file.

### Look up the tag in the build script

Run `git` in the build script to resolve `v<version>` to a commit. Rejected because release builds
and source archives may lack a full clone with tags.

### Check in a commit one release behind

Write the previous release's commit into the starter file and update it at each release. Rejected
because the pin would name code from a different version than the installed CLI.

### Resolve the commit with `git ls-remote` at init time

Ask GitHub for the tag's commit when `stomme init` runs. Rejected because it needs network access
and depends on the tag at init time instead of the installed package's release.

### Follow `main` commits with Renovate

Point each call at a `main` commit and let Renovate advance it. Rejected because `main` commits
skip the release gate, run mismatched workflow and CLI versions, and open a pull request on every
stomme merge.

### Version the workflows separately

Give the workflows their own version and release train. Rejected because it adds a second release
train and gate while the workflows still depend on one CLI version.
