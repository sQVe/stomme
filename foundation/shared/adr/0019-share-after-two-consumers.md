# ADR 0019: Share code only once two consumers need it

**Date**: 2026-12-18\
**Status**: Accepted

## Context

Code in a shared module can be used by every module that the import table allows. Code moved there
for a need that nobody has shown becomes a dependency that others may start to rely on.

## Decision

Feature code stays with its feature. Code moves to a shared module only once two existing consumers
need it. Types live in the module that owns them. The
[structure guide](../structure.md#code-placement) holds the rules for code placement.

## Consequences

A shared module holds only code that has two real users. A second consumer may copy a few lines
before the move, until the second need is clear.

## Alternatives considered

Moving code to a shared module when it is first written avoids a later move. Rejected because the
second consumer may never exist, and the shared module then holds code that only one feature uses.
