# ADR 0034: Delete the old path when an interface changes

**Date**: 2026-12-18\
**Status**: Accepted

## Context

Agents add backwards compatibility without being asked: a deprecated alias next to a renamed
function, an optional parameter for the old call shape, or a branch that still reads an old config
key. When every caller is in the repository, these paths serve no one, and nobody removes them
later.

## Decision

When an interface changes, update its callers in the repository and delete the old path. Do not keep
deprecated aliases, optional parameters for the old call shape, branches for old config keys, or
re-exports of moved symbols. The
[coding guide](../coding.md#drop-backwards-compatibility-by-default) holds the rules.

## Consequences

Internal renames leave no dead paths. A change breaks every user outside the repository unless the
rule in [ADR 0035](./0035-ask-about-outside-users.md) applies.

## Alternatives considered

Keeping compatibility by default protects outside users, but it leaves dead paths in every internal
rename.
