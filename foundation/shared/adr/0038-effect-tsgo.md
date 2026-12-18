# ADR 0038: Check Effect code with `effect-tsgo`

**Date**: 2026-12-18\
**Status**: Accepted

## Context

This ADR applies only to a package of a project that selects the `effect` layer, where the package's
source imports `effect` or an `effect/*` module.

Plain `tsc` accepts Effect-specific mistakes, such as an Effect that is never executed or a signature
that is incomplete.

## Decision

Effect packages typecheck with `effect-tsgo` (`@effect/tsgo`), and its errors, warnings, and
suggestions all fail the check. The `effect` layer's guide
holds the setup.

## Consequences

The check catches Effect-specific mistakes before a merge. `@effect/tsgo` must support a TypeScript
version before a project can upgrade to it. A new `@effect/tsgo` version may add suggestions that fail
the check until the code follows them.

## Alternatives considered

Effect diagnostics in the editor only, with plain `tsc` in the check, stop no change. A diagnostic that
only an editor shows does not block a change that breaks it.
