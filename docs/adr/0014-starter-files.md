# ADR 0014: Compose new projects from owned starter files

**Date**: 2026-11-17\
**Status**: Accepted\
**Related**: [ADR 0002 (One versioned foundation for every project)](./0002-purpose-and-design.md),
[ADR 0005 (Separate languages, framework layers, and roles)](./0005-languages-and-layers.md)

## Context

A new project needs its required parts before `stomme check` passes: `stomme.toml`, `AGENTS.md`,
the ADR index, build files, and a full check. Projects select framework layers as
[ADR 0005](./0005-languages-and-layers.md) describes. A template per combination would grow with
the number of combinations.

The TypeScript base and a layer can both add to `package.json`. ADR 0005 forbids an order that
changes meaning, so a later source must not replace what an earlier one set. A starter must also
never overwrite a person's work.

## Decision

`stomme init` composes a project from starter files, with one source for the common base, one
for TypeScript, and one for each selected layer.

### Skeleton layout

Each source owns one `skeleton/` folder next to the shared material it belongs to:

- `foundation/common/skeleton/` for files `init` writes to every project, including `LICENSE`.
- `foundation/languages/typescript/skeleton/` for the TypeScript base.
- `foundation/layers/<layer>/skeleton/` for a layer.

A skeleton holds `files/`, whose files keep their project-relative path, and `merge/`, whose files
are fragments of a shared target at the same path. `{{name}}`, `{{version}}`, and `{{commit}}` are
replaced in every path and text, and `{{styleImports}}` and `{{lintPresets}}` append any lint
presets added by selected layers to TypeScript's single `vite.config.ts`. `{{commit}}` is the
release commit, so a starter can pin a shared workflow by commit as
[ADR 0016](./0016-pin-the-sync-workflow-by-release-commit.md) records. A release carries its
starters with its synced text.

A layer that needs set-up steps puts them in `docs/<layer>.md` in its skeleton. The language's
`docs/development.md` links that path pattern, because whole-file ownership stops a layer from
adding a step to the language's file.

### Ownership and merge rules

- A whole file has one owner. Two sources that both own a path are an error, even with equal
  bytes, so no source relies on another source's copy.
- A merge target takes fragments from any number of sources, but no source may also own it as a
  whole file. Only JSON and TOML targets merge.
- Objects merge key by key. Arrays keep every distinct item in first-seen order. Equal values
  merge. Two different values at one key are an error that names both owners and the dotted key.
- The TypeScript base's `scripts.typecheck` is the one value a layer may replace, so a layer
  with its own type checker, such as `effect`, keeps one type-check pass before the tests. Two
  layers that both set it are still an error.
- Sources apply in a fixed order: common, TypeScript, then layers by name. Merged
  keys are written sorted, so the selection order on the command line never changes the output.
- `stomme.toml` is generated from the request, not copied from a skeleton.
- After writing, `init` runs `sync`, so `docs/stomme/`, the record, and the managed `AGENTS.md`
  block come from the same code as every later update. The common skeleton provides `AGENTS.md`,
  because `sync` writes the block only into an existing file.

### Empty folders only

`init` writes only into an empty folder; an existing `.git` is allowed. It validates the request
and plans every file before the first write, so an invalid request writes nothing.

### One full check

`stomme init` sets `full_check = ["pnpm", "run", "check"]` in `stomme.toml`, as
[ADR 0019](./0019-full-check-in-stomme-config.md) describes. The starter's check runs
`stomme check`, so a new project fails on drift from its first commit. It runs each
`check:layer:<layer>` script after the tests and before `stomme check`. A layer adds a check this
way because merge refuses a second value for `scripts.check`, so no layer can extend the
language's check script itself. Each layer uses its own key, such as `check:layer:herdr`, and pnpm
runs every matching script, fails when one fails, and passes when none match.

## Consequences

### Positive

- A new layer adds one skeleton, not a template for each combination.
- A clash between two choices fails before any write and names both owners.
- A new project passes `stomme check` and its full check without hand edits.

### Negative

- Only JSON and TOML files can take fragments. Other shared files need one owner.
- Merged JSON and TOML lose comments and key order, because they are parsed and rewritten.
- `init` cannot add a layer or role to an existing project; that change is made by hand.
- TypeScript roles need a later decision on their folders.

## Alternatives considered

### One template per combination

Keep a complete project template for each language, layer, and role combination. Rejected because
the templates grow with the combinations and copy the same files many times.

### Later sources override earlier ones

Let a later source replace a whole file or a value an earlier source set. Rejected because order
would change meaning, which [ADR 0005](./0005-languages-and-layers.md) rejects for rules.

### Init into an existing project

Merge the starters into a folder that already has files. Rejected because `init` would have to
decide which of a person's edits to keep. Adopting an existing project stays a manual step.
