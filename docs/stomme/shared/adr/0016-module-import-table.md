# ADR 0016: Name shared code as modules in a project-owned import table

**Date**: 2026-12-18\
**Status**: Accepted

## Context

Agents build features as slices in parallel branches. Each slice adds the shared helper it needs, so
the same helper appears in several files, and shared files import each other in whatever direction
was convenient. A reader cannot tell which file owns a concept or which files may depend on it.

Each project has its own capabilities, so shared rules cannot name the modules. They can only say
how a project names them and which directions they may take.

## Decision

Shared production code forms a closed list of capability modules. The project owns an import table
that allows one direction between them, and keeps the list and the table in a bounded field in
`stomme.toml`. Naming the modules and their edges in one place gives every agent the same answer to
"where does this go" and "may this use that". The
[structure guide](../structure.md#modules-and-the-table) holds the rules for modules, and
[Rows](../structure.md#rows) holds the rules for table rows.

## Consequences

One list and one table answer where shared code goes and which modules may depend on it. A folder
row covers a whole folder, so a module with many files needs one row. A new shared module or edge
needs a table change, which adds a step for small helpers. An open module has no private files, so
other modules may come to depend on any of its files.

## Alternatives considered

Layer folders such as `domain/`, `application/`, and `adapters/` say little about who owns a job,
and they invite empty scaffolding.

A row that names only an entry file covered one file when the entry had another name than its
folder. The rest of the folder then belonged to no module.

A documented copy of the table needs edits in step with the real table, which already answers the
question. One shared list of module names would force names on projects, because projects own
different capabilities.
