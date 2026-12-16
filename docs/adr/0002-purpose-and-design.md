# ADR 0002: One versioned foundation for every project

**Date**: 2026-11-13\
**Status**: Accepted

## Context

Projects copy coding rules, documentation policies, and tooling when they start. The copies miss
parts and drift apart. A person must then find and repair the same gap in each project.

Shared packages already distribute rules, but version drift remains possible unless each project's
full check enforces its pin. Projects also need different modules and capability names, so sharing
a foundation must not force them to share application architecture.

## Decision

stomme owns one versioned foundation of shared rules, starter files, checks, and a sync command for
personal TypeScript projects. Each project pins a version, and its full check fails on drift.

### Shared rules and local choices

- stomme owns general and TypeScript coding guides, shared ADRs, the ADR template, structural role
  names, and starter files. Projects select framework layers as defined in
  [ADR 0005](./0005-languages-and-layers.md).
- Projects own their capability names, module import tables, and project decisions. `stomme.toml`
  holds the schema version, `full_check`, layers, role paths, module table, and bounded exceptions.
  `docs/adr/` holds only project ADRs, numbered on their own.
- `docs/stomme/` holds synced shared text that projects never edit. Its layout mirrors `foundation/`
  (`shared/`, `languages/typescript/`, and `layers/<name>/`) so relative links keep working.
- The owned set also holds generated OCR files built from the selection and optional
  `.opencodereview/rule.json`: `docs/stomme/ocr-rules.json` and one Markdown file per entry in
  `docs/stomme/ocr-rules/`. Link checks cover the mirrored Markdown files, because rule texts quote
  each guide under its repository path. [ADR 0017](./0017-open-code-review.md) records the review
  and rule file format.
- `docs/stomme/.sync-record.toml` records the release version and a content hash for each synced
  path. `sync` writes it last.
- `sync` writes each file through a staging file beside it with the reserved `.stomme-staging.`
  prefix, so a crash leaves no half-written file. After checks pass, a later run removes untracked
  `.stomme-staging.` files from folders it writes to.
- `sync` takes no lock. Two runs of one release write identical bytes. A run whose staging file
  another run removed fails cleanly so a retry succeeds.
- `AGENTS.md` holds one managed block between `<!-- stomme:start -->` and `<!-- stomme:end -->`
  markers. The sync record hashes that block. Text outside the markers belongs to the project.
- `stomme.toml` must be a regular file. `check` and `sync` refuse a symbolic link or any other file
  type as a broken installation, and neither follows the link. Checks assume the checkout stays
  unchanged while they run. The `stomme-imports` plugin still follows links because `check` already
  fails that project.
- The TypeScript style package lives in `packages/style` and publishes as `@sqve/stomme-style` with
  its own version. It holds the `stomme-imports` plugin, because no project uses the import rules
  without the style. `@sqve/mutation` stays separate, and stomme pins its version.

### Distribution and enforcement

- The CLI provides `init`, `sync`, `guides`, `check`, `signals`, and `ocr-coverage`. The
  `stomme-imports` plugin in `@sqve/stomme-style` supplies the import rules. The CLI and the plugin
  read the same project configuration.
- A consumer loads coding guides from the project's synced text and uses its bundled guides only
  when stomme is absent ([ADR 0013](./0013-consumer-guides.md)).
- `sync` writes the owned set for the installed release and selected layers, including the generated
  OCR files. It updates the managed `AGENTS.md` block and leaves text outside the markers alone.
- `sync` sets every package pinned in `packages.toml` (the other stomme npm packages and
  `vite-plus`) that the project already declares in `dependencies` or `devDependencies` to the
  release's pinned version, and never adds a package.
- Before writing, `sync` checks every relative link in mirrored Markdown files and refuses any file
  whose bytes match neither the record nor the new content. It writes the record last.
- Checks reject changed synced text, missing required files, invalid ADR indexes, broken layout or
  imports, and dependency version drift. Existing projects may record violations by path and rule,
  but the list may only shrink.
- The shared rules table is generated from the rule registry in `packages/cli`. Each row names the
  rule's ID, owner, and status. Each enforced CLI rule has a passing and a failing fixture. A local
  check is removed only after stomme passes its fixtures. Rules not enforced remain explicitly
  identified as such.
- Renovate updates the `@sqve/stomme` package and the sync and OCR workflow references in one
  update. It leaves the packages pinned in `packages.toml` alone. The package pin is a bare exact
  version, and the workflow references are commits with trailing `# v<version>` comments.
- The sync workflow then writes synced files and package pins, and runs CI on the final commit.
  Sync must be idempotent and stop on a push conflict.
- stomme follows its own rules. Project adoption and enforcement are separate work from the initial
  repository setup.

## Consequences

### Positive

- A shared rule has one owner instead of a copy maintained in each project.
- A full check catches drift instead of relying on a person to notice it.
- Familiar structural names do not replace project-owned capabilities or decisions.
- Version pins make updates explicit and allow rollback.

### Negative

- A faulty shared rule can break several projects at once.
- Starter files and language-specific checks need continued maintenance.
- Adoption requires checking enforcement parity before removing existing checks.
- Automated sync needs permission to push to update branches.
- Two sync runs on one folder at the same time can make one of them fail, and that run must be
  started again.

## Alternatives considered

### Tau owns the foundation

Put shared rules and checks in Tau. Rejected because every project would need Tau tooling, and
foundation changes would require a Tau update.

### A starting template and a drift report

Copy a template at project creation and report differences later. Rejected because reporting does
not prevent drift, and each copied check still needs separate maintenance.

### Identical application structure everywhere

Require every project to use the same modules and capability names. Rejected because purposes and
languages differ; only shared structural roles need shared names.

### Links that resolve inside the project

Accept a `stomme.toml` link whose target resolves inside the project. Rejected because each
reader would resolve targets itself, and the gate would still write through the link.

### Lock the synced folder for the whole run

Hold an exclusive lock on a file in the folder while a run plans and writes, so a second run waits.
Rejected because Node has no portable advisory file lock, and a lock file left by a crashed run
needs stale-lock handling. Two runs of one release write the same bytes anyway.
