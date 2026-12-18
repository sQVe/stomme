# ADR 0028: Return outcomes as discriminated unions by default

**Date**: 2026-12-18\
**Status**: Accepted

## Context

Some libraries carry failures in their own typed channel instead of the return value. A project that
uses one cannot also return discriminated unions without two styles for one job. A package that uses
no such library still needs one plain way to name its outcomes.

## Decision

By default, a function returns a discriminated union of the outcomes a caller branches on. It throws
for invalid input and failed operations that no caller tells apart. An `Error` subclass is added
only when production code catches that exact condition. A selected layer may replace this default,
as [ADR 0026](./0026-layer-default-mechanisms.md) allows. The
[TypeScript guide](../../languages/typescript/guide.md#default-mechanisms-for-packages-that-do-not-import-effect)
holds the default mechanism.

## Consequences

A union names each outcome in the type and needs no library. A project that carries failures in a
typed channel follows the same principles without a second style.

## Alternatives considered

A shared `Result` type for TypeScript code would need a migration. A discriminated union already
names each outcome, so the migration touches working code for no caller's gain.

Making this default the only mechanism for every project would force a project that uses a typed
error channel to write its own ADR to override this one.
