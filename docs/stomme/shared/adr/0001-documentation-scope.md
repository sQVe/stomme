# ADR 0001: Documentation scope and the ADR process

**Date**: 2026-11-15\
**Status**: Accepted

## Context

Feature pages restate what code and tests already decide, such as limits, key bindings, and command
behavior. Each feature change must then be made in two places, and the prose drifts from the code.

Code shows what a feature does, but not always why it was designed that way. A project needs one
place for those reasons.

ADRs that never change drift in their own way. When each rule change gets a new ADR that partly
replaces the old one, chains form, and a reader must combine several files to find the current rule.

## Decision

Projects document decisions, not features. ADRs record lasting reasons, and code and tests state
behavior.

### Where content lives

- Code and tests state behavior.
- Shared decisions live in these shared ADRs. A project's `docs/adr/` holds only its own decisions,
  numbered on their own.

The [documentation guide](../documentation.md#where-content-lives) holds the other rules on where
content lives.

### Adding and changing documents

The [documentation guide](../documentation.md#adding-and-changing-documents) holds the rules for
adding a page or an ADR.

### Keeping ADRs current

- An ADR states the current decision. When its details change, edit the ADR in place, in the same
  change as the code.
- Supersede an ADR only when its core choice reverses. The new ADR then states the whole current
  rule, so a reader never has to combine two ADRs.

The [documentation guide](../documentation.md#keeping-adrs-current) holds the other rules for
keeping ADRs current.

### The index

The [documentation guide](../documentation.md#the-index) holds the rules for the index.

## Consequences

### Positive

- Fewer descriptions of behavior to keep in sync with code.
- A reader finds the current form of a decision in one ADR.
- A check finds an ADR that the index leaves out, lists twice, or labels wrong.

### Negative

- Readers who want details beyond a published package's usage reference must read the code and tests.
- A published package's usage reference can repeat behavior from code and tests, and drift from it.
- A reader who wants a guided tour of a feature does not get one.
- Every change to a decision must update its ADR in the same change, or the ADR drifts from the code.
- The reasoning behind an earlier version of a decision lives only in Git history.

## Alternatives considered

### A page per feature

Keep a page per feature under `docs/`. Rejected because it duplicates behavior defined in code and
can drift as the code changes.

### Pages next to each feature

Move each page next to the code it describes. Rejected because, although it shortens the distance,
it still asks every feature change to update prose that repeats the code.

### A new ADR for every change

Keep each ADR as written and record every change in a new ADR that supersedes it. Rejected because
it builds chains of superseded ADRs, and a reader must combine several files to find the current
rule.

### Copy the shared decisions into each project

Let each project keep its own copy of these decisions in its `docs/adr/`. Rejected because the
copies drift apart, and each project fixes the same wording on its own.
