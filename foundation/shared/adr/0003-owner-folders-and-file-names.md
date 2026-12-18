# ADR 0003: Owner folders, entry files, and file names

**Date**: 2026-11-15\
**Status**: Accepted\
**Related**: [ADR 0002 (Capability modules with a project-owned import table)](./0002-capability-modules.md)

## Context

[ADR 0002](./0002-capability-modules.md) decides which modules exist and which may use which. It says
nothing about how code is arranged inside a module. Without a rule, features go into a few central
files.

Agents write most features as slices that run in parallel branches. When every slice edits the same
central file, the branches conflict there. A reader must also scan one long file to find one
feature. The conflicts come from shared editing paths, not from size.

File names that mix word orders inside one module hide which file is the entry and which files
belong together. A strict rule that puts the owner noun first in every name fixes mixed modules, but
it makes some established names worse. A name such as `incompleteReport` becomes `reportIncomplete`,
and a reader can no longer tell the owner from the name.

## Decision

Each module grows from a flat file into a folder with an entry file, owner behavior lives in private
files named for their job, and no module has a catch-all file.

### Folders and entry files

The [structure guide](../structure.md#folders-and-entry-files) holds the rules for folders and entry
files.

### Owners and coordinators

The [structure guide](../structure.md#owners-and-coordinators) holds the rules for owners and
coordinators.

### No catch-all files

The [structure guide](../structure.md#no-catch-all-files) holds the rules against catch-all files.

### File names

The [structure guide](../structure.md#file-names) holds the rules for file names.

## Consequences

### Positive

- Parallel slices for different owners edit different files, so they conflict less.
- The path shows a module's size, and a reader can tell its entry from its other files.
- A reader finds a feature by its noun, and finds one concept under one noun.
- Coordinators stay short because they hold dispatch and ordering only.

### Negative

- One feature spans several small files, so a change opens more files.
- A module's second file moves its first file, which touches every use of it.
- Each new command or layout slot still edits its coordinator once to register.
- Which noun names a concept is a judgment call, and two slices can pick different nouns for one
  feature.
- File names repeat across folders, such as `feedback/diff.ts` and `review/diff.ts`, so a reader
  needs the path to tell them apart in an editor tab or a stack trace.

## Alternatives considered

### Keep growing the central files

Keep one file per module and rely on review to keep it readable. Rejected because every parallel
slice would edit the same blocks.

### Split by kind of code

Use files such as `types`, `handlers`, and `parsers` inside each module. Rejected because one feature
would spread across every file, and a shared `types` file becomes a catch-all.

### One folder per feature across modules

Use one folder per feature that holds its store, command line, and UI code. Rejected because pure and
UI code would share a folder, and the import table could no longer tell them apart.

### Owner noun first in every file name

Require `<owner><job>` for every private file. Rejected because it made established names worse,
such as `incompleteReport` turning into `reportIncomplete`. The local-family rule already keeps one
concept's files together.

### Owner noun in every file inside a folder

Name each file inside a folder `<owner><job>`, such as `feedback/feedbackDiff.ts`. Rejected because
the path already names the owner, and the repeated noun makes every name longer without telling the
reader anything new.

### Check that each noun family sits in its owner's folder

Report every file that shares an owner's noun and sits outside the owner's folder. Rejected because
a name-prefix match flagged correct families, such as `verify` beside `verifyDecisions`. Projects
recorded most reports as violations instead of moving files.

### Rename on touch

Rename a file to the current rules whenever a change touches it. Rejected because a rename changes
importers and tests. That widens the merge surface of feature work that overlaps other branches.
