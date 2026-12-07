# ADR 0018: Use Effect for errors and services in stomme's own code

**Date**: 2026-12-05\
**Status**: Accepted\
**Related**:
[Shared ADR 0012 (Effect for errors and services under the `effect` layer)](../stomme/shared/adr/0012-effect-mechanism.md),
[Shared ADR 0006 (Narrow side effects, as records of functions by default)](../stomme/shared/adr/0006-side-effect-records.md)

## Context

The stomme CLI and the repository tasks read and write project files, run outside tools, and must
report each failure in a way the caller can read. Shared ADRs 0005 and 0006 set the principles for
this, and a selected layer may replace their default mechanisms.

stomme's other packages, the style preset and the imports plugin, run inside Oxlint and do plain
I/O. They have no use for an Effect runtime.

## Decision

stomme selects the `effect` layer in its `stomme.toml`, so `packages/cli` and `packages/xtask`,
which import `effect`, follow shared ADR 0012 and the
[Effect guide](../../foundation/layers/effect/guide.md). `packages/style` and
`packages/imports` keep the default mechanisms.

### Version

- stomme uses Effect major version 4. A new major version needs an edit of this ADR.

### stomme's own choices

- The entry point of the CLI and of the tasks provides the layers from `@effect/platform-node`.
- Path handling does no I/O, so code imports `node:path` directly.
- A check succeeds with the list of problems it found, and it fails only when it cannot do its job.
- Name a schema in camelCase, such as `manifestSchema`, as the shared style preset requires.

### Effect diagnostics

The `typecheck` script of `packages/cli` and `packages/xtask` runs `effect-tsgo tsc` in place of
`tsc`, so the type-check step reports the Effect diagnostics that `effect-diagnostics` asks for.
The CLI's build still runs plain `tsc` over its sources.

## Consequences

### Positive

- stomme's CLI follows the same layer that projects select, so its code is an example for them.
- The shared style preset applies unchanged to the CLI and the tasks.

### Negative

- Effect is a large dependency of the CLI, and its major versions change API names.
- The packages of one repository follow two mechanisms.

## Alternatives considered

### Follow the default mechanisms without Effect

Write discriminated unions and records of functions by hand. Rejected because stomme is where the
`effect` layer is tried before projects adopt it, and the trial needs real code.

### Effect in every package

Move the style preset and the imports plugin to Effect too. Rejected because Oxlint calls their rules
synchronously, so an Effect runtime would add a layer with no service to provide.

### Effect 3

Use the previous major version. Rejected because version 4 is the stable major, and stomme has no
version 3 code to keep.
