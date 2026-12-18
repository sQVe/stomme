# ADR 0033: Use records of functions as the default effect mechanism

**Date**: 2026-12-18\
**Status**: Accepted

## Context

Some libraries provide side effects through their own typed mechanism. A project that uses one
cannot also pass hand-written records without two styles for one job. A package that uses no such
library still needs one plain way to pass effects.

## Decision

By default, a module receives its side effects as a narrow record of functions. Each module declares
its own record as an object type beside its code. The entry point builds the production functions,
and tests pass fakes. Do not use service containers or interfaces with one implementation. A
selected layer may replace this default, as [ADR 0026](./0026-layer-default-mechanisms.md) allows.
The
[TypeScript guide](../../languages/typescript/guide.md#default-mechanisms-for-packages-that-do-not-import-effect)
holds the default mechanism.

## Consequences

Tests pass only the fakes a module uses, and those fakes record calls for assertions after the
action. Two consumers of the same effect declare similar records, and the entry point wires every
record by hand.

## Alternatives considered

When each effect has one production implementation, using adapter interfaces and a service container
by default adds an extra type with no choice.

Direct calls with a mocking library make tests depend on global state, and pure modules gain I/O.

Making this default the only mechanism for every project would not fit a library whose effects are
already services. A project that uses one would have to wrap each service in a record, or write its
own ADR to override this one.
