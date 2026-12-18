# ADR 0002: Capability modules with a project-owned import table

**Date**: 2026-11-15\
**Status**: Accepted\
**Related**: [ADR 0003 (Owner folders, entry files, and file names)](./0003-owner-folders-and-file-names.md),
[ADR 0004 (Shared roles, TypeScript, and framework layers)](./0004-roles-languages-and-layers.md),
[ADR 0006 (Narrow side effects, as records of functions by default)](./0006-side-effect-records.md)

## Context

Agents build features as slices in parallel branches. Each slice adds the shared helper it needs, so
the same helper appears in several files, and shared files import each other in whatever direction
was convenient. A reader cannot tell which file owns a concept or which files may depend on it.

Folders such as `domain/`, `application/`, and `adapters/` describe layers, but they do not say who
owns a job. A rule that lives only in prose drifts, because agents copy nearby code. Boundaries need
a mechanical check.

Each project has its own capabilities, so the shared rules cannot name the modules. They can only say
how a project names them and which directions they may take.

## Decision

Shared production code forms a closed list of capability modules. An import table owned by the
project allows one direction between them. The project keeps the list and the table in a bounded
field in `stomme.toml`, and a check refuses any use that crosses the table. Naming the modules and
their edges in one place gives every agent the same answer to "where does this go" and "may this use
that".

### Modules and the table

The [structure guide](../structure.md#modules-and-the-table) holds the rules for modules and the
table, and the [testing guide](../testing.md#fakes-and-assertions) holds the rule on test support.

### Rows

The [structure guide](../structure.md#rows) holds the rules for rows.

### Dependency direction

The [structure guide](../structure.md#dependency-direction) holds the rules for dependency
direction.

### Code placement

The [structure guide](../structure.md#code-placement) holds the rules for code placement.

### Existing projects

The [ratchet guide](../ratchet.md#recorded-violations) holds the rules for recording existing
violations.

## Consequences

### Positive

- One list and one table answer where shared code goes and which modules may depend on it.
- The check refuses a wrong use at check time, so the structure does not rely on review.
- Pure modules run in tests without fakes.
- A folder row covers a whole folder, so a module with many files needs one row.

### Negative

- A new shared module or edge needs a table change, which adds a step for small helpers.
- A project with existing violations carries a list until it removes them.
- An open module has no private files, so other modules may come to depend on any of its files.

## Alternatives considered

### Layer folders

Use layer folders such as `domain/`, `application/`, and `adapters/`. Rejected because the folder
names say little about who owns a job, and they invite empty scaffolding.

### Import rules written only in docs

Describe the allowed edges in a document and rely on review. Rejected because agents copy nearby
code, and a rule without a check drifts.

### Rows that name only an entry file

Let a row name its entry file and treat it as a folder only when the entry is named after its
folder. Rejected because a row whose entry had another name covered one file, and the rest of the
folder belonged to no module.

### A documented copy of the table

Keep the table in a project ADR as well, and check that both copies agree. Rejected because the
copies need edits in step, and the checked table already answers the same question.

### One shared list of module names

Let stomme name the capability modules every project must have. Rejected because projects own
different capabilities, and a shared list would force names that fit no project.
