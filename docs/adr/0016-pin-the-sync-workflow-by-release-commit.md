# ADR 0016: Pin the sync workflow by release commit

**Date**: 2026-11-23\
**Status**: Accepted\
**Related**:
[ADR 0012 (Release every package from one gated tag)](./0012-release-train.md),
[ADR 0014 (Compose new projects from owned starter files)](./0014-starter-files.md),
[ADR 0020 (Distribute the CLI as an npm package)](./0020-npm-distribution.md)

## Context

A project's sync workflow calls a reusable workflow in the stomme repository by tag, as in
`sQVe/stomme/.github/workflows/sync-update.yml@v0.2.3`. The workflow runs `stomme sync` with an app
token, so it writes to the project. A project's OCR caller calls a second reusable workflow the same
way, as in `sQVe/stomme/.github/workflows/ocr-review.yml@v0.2.3`, and reviews every pull request
push.

A tag is a moving name. Anyone who can push a tag in stomme, or a compromised account, can point
`v0.2.3` at different code, and every project then runs that code on its next sync or review. The
project's review sees no change, because its own file still says `v0.2.3`.

`stomme sync` writes the shared rules and guides into the project. It must not rewrite the workflows
that call it, or every sync would produce a diff on a file the project owns.

## Decision

Both calls are pinned by the commit of the release tag, with the version as a comment:
`uses: sQVe/stomme/.github/workflows/sync-update.yml@<40-hex commit> # v0.2.3` and
`uses: sQVe/stomme/.github/workflows/ocr-review.yml@<40-hex commit> # v0.2.3`.

### Where the commit comes from

`stomme init` writes the calls. In 0.2.x, a release build embeds the commit of its tag, taken from
`GITHUB_SHA` when `GITHUB_REF` is `refs/tags/v<version>`. The build script, not the
process environment, decides this, so an exported value cannot embed an arbitrary commit.

The TypeScript CLI reads the commit from the `release.json` file in its package, in the form
`{ "commit": "<40-hex commit>" }`. The file is data beside the code, so the code needs no build
step that replaces a value in it.

The release writes that file while it packs the CLI, and removes it afterwards, so a checkout has
none. It resolves the release tag to its commit, including for annotated tags. It refuses a tag
that does not name the CLI version, so the package never names the commit of another version.

A CLI that knows no commit, such as one run from a checkout, reads `STOMME_RELEASE_COMMIT`. The
commit of a release wins over the variable, so the variable cannot change what a released CLI
writes. `stomme init` refuses without either, because a wrong or empty commit would write a call
that does not resolve.

### Keeping the pin current

A pin would otherwise stay on an old commit forever. The shared Renovate preset finds both forms,
the tag and the commit with its comment, for each reusable workflow, sync and OCR, and rewrites a
tag call to the commit form. One manager covers both workflows and records the workflow name as the
dependency type, so a consumer can select one workflow with `matchDepTypes`. It matches only the
unquoted `uses:` form that `stomme init` writes, because Renovate's replacement template cannot
carry a quote into its output. A hand-quoted call stays unchanged rather than being corrupted. The
preset resolves the commit through the `github-releases` datasource, which looks up the commit of
the exact tag name, so the version keeps its `v` prefix. A `packageRules` entry with `pinDigests`
adds the commit to a tag call that has none, for workflow files only.

The preset puts both calls and the `@sqve/stomme` npm package in one `stomme` group. One pull
request then moves the package and both commits, so the calls never name another version than the
installed package.

### Between two releases

A project pins only a release commit, with a `# v<version>` comment whose version equals the
version of the stomme it has installed. In 0.2.x that is the `version` in its `stomme.toml`. In the
TypeScript CLI it is the version of the installed `@sqve/stomme` package. A project never pins a
`main` commit, even for a fix it needs: a `main` commit skipped the release gate, and the workflow
would run with a binary of another version. A project can keep its release pin during the
TypeScript port. `stomme check` refuses every other form of a call to a reusable stomme workflow,
including a call that names another version (rule `workflow-pin`). The TypeScript CLI checks the
calls of every project, also one without a valid `stomme.toml`, because the check reads no
configuration.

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

- The commit is not readable as a version, so the comment must stay next to it.
- A hand-written workflow must look up the commit, because 0.2.3 was not tagged when this decision
  was recorded and no real commit is shown in the README.
- A CLI packed outside the release has no `release.json`, so its user must set
  `STOMME_RELEASE_COMMIT`, or `stomme init` refuses.
- A workflow fix needs a release before a project can use it.

## Alternatives considered

### Pin by tag

Keep `@v0.2.3` and rely on the tag. Rejected because the tag can be moved after a project reviewed
it, and the project's file does not change when it is.

### Look up the tag in the build script

Run `git` in the build script to resolve `v<version>` to a commit. Rejected because the release
build lacks a full clone with tags. A build script that needs the network or a Git repository fails for
a consumer building from a source archive.

### Check in a commit one release behind

Write the previous release's commit into the starter file and update it at each release. Rejected
because the written pin would name code that is not the version the project installs, and a missed
update leaves it further behind with no check.

### Resolve the commit with `git ls-remote` at init time

Ask GitHub for the tag's commit when `stomme init` runs. Rejected because it needs network access
and a repository URL, and the result would depend on the tag at that moment instead of the release
the binary came from.

### Follow `main` commits with Renovate

Point each call at a `main` commit and let Renovate follow new commits. Rejected because a `main`
commit skipped the release gate, the workflow runs with a binary of another version, and every
stomme merge would open a pull request in every project.

### Version the workflows separately

Give the workflows their own version and release train. Rejected because it needs a second release
train and gate, and the workflow still picks a binary version.
