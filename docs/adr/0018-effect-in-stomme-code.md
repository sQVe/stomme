# ADR 0018: Use Effect for errors and services in stomme's own code

**Date**: 2026-12-05\
**Status**: Accepted\
**Related**:
[Shared ADR 0005 (Typed results, throws for bugs, and parsing once)](../stomme/shared/adr/0005-results-and-parse-once.md),
[Shared ADR 0006 (Narrow side effects, as records of functions by default)](../stomme/shared/adr/0006-side-effect-records.md),
[Shared ADR 0007 (Test placement, names, and fakes)](../stomme/shared/adr/0007-test-placement-and-fakes.md)

## Context

The stomme CLI and the repository tasks read and write project files, run outside tools, and must
report each failure in a way the caller can read. Shared ADR 0005 answers this with discriminated
unions and throws. Shared ADR 0006 passes side effects as records of functions and forbids service
containers.

Effect does both jobs in one library. It carries typed errors in an error channel, and it provides
side effects as services through layers. A layer is a service container, so Effect code cannot
follow shared ADR 0006. Code that used Effect and also followed both shared ADRs would have two
error styles and two ways to pass an effect.

No project that uses stomme has tried Effect. Changing the shared ADRs would bind every such
project before one of them has used it.

The ADR checks in `packages/cli` are written this way, and they pass the full `packages/style`
preset with no rule changed.

## Decision

The CLI in `packages/cli` and the repository tasks use Effect 4 for failures and side effects. For
this code, this ADR replaces shared ADRs 0005 and 0006. Projects that use stomme keep following
the shared ADRs.

### Version

- stomme uses Effect major version 4. `effect` and every `@effect/*` package are pinned to one
  exact version and change together.
- A new major version needs an edit of this ADR.

### Where Effect applies

- A function that does I/O, or that fails in a way its caller handles, returns an `Effect`.
- Pure code stays plain functions that return plain values and do not import Effect. Parsing text
  and comparing values are pure.
- An exported function that returns an `Effect` writes out its full type,
  `Effect.Effect<Value, Error, Services>`. The signature then shows what the function can fail
  with and which side effects it reaches.
- Only the entry point and tests run an `Effect`. Other code returns it.

### Errors

- A failure a caller branches on is a tagged error class, made with `Data.TaggedError`, in the
  error channel. Each condition has its own class.
- A failed platform operation, such as a file that cannot be read, stays the platform's own error
  in the error channel. Wrap it only when a caller branches on the wrapped condition.
- A bug is a defect: throw where it happens, or use `Effect.die`. A bug never goes in the error
  channel. Checks for impossible states run in every build and never check input.
- A finding is a value, not an error. A check succeeds with the list of problems it found, and it
  fails only when it cannot do its job.
- The entry point turns an error into user text, once.
- Parse untrusted data once, where it enters, with Effect Schema. Pass trusted types inward. Name a
  schema in camelCase, such as `manifestSchema`, as the shared style preset requires.

### Services

- A side effect reaches code as an Effect service. Code outside a layer does not import an I/O
  module such as `node:fs`.
- Use Effect's own service when it has one, such as `FileSystem` for files. Declare a stomme
  service only for a boundary Effect has no service for, as a `Context.Service` class beside its
  consumer, with its production layer.
- A function yields a service where it uses it. Services are not passed as arguments.
- The entry point provides the layers, once, from `@effect/platform-node`. No module provides a
  layer for itself.
- Path handling does no I/O, so code imports `node:path` directly.
- Outside tools run as argument lists, never through a shell string.

### Tests

Shared ADR 0007 still sets where tests live, how they are named, and what they may fake. Where it
names the records of functions of shared ADR 0006, use a layer.

- Tests use plain Vitest. A test runs its `Effect` through one helper in `tests/`, which provides
  the layers and a scope.
- Code that reads or writes files runs against a temporary directory through the real Node layer.
  The directory belongs to the scope, so it is removed when the test ends.
- A test of a rule's fixture pair, or of the repository's own files, reads the checked-in folder
  through the same helper.
- A test fakes a service only for an outcome the real boundary cannot produce in a test, such as a
  denied read. It replaces only the operation it needs on the real service, with
  `Effect.updateService`.
- A test of a pure function calls it directly, without Effect.

## Consequences

### Positive

- A signature shows a function's failures and its side effects, and the compiler checks both.
- Pure code needs no Effect, so most rules are tested as plain functions.
- File access, processes, and the clock come from one library.
- The shared style preset applies unchanged.

### Negative

- stomme's own code follows different rules for errors and side effects than the projects it
  serves, so its code is not an example for them.
- Effect is a large dependency of the CLI, and its major versions change API names.
- A reader must know generators and Effect's three type parameters to follow I/O code.
- The exact pins must move together on every Effect update.

## Alternatives considered

### Follow shared ADRs 0005 and 0006 without Effect

Write discriminated unions and records of functions by hand, as the shared ADRs describe. Rejected
because stomme is where Effect is tried before the shared ADRs are reviewed, and the trial needs
real code.

### Effect with records of functions

Use Effect for errors, and pass side effects as the records of shared ADR 0006 instead of layers.
Rejected because Effect's file system, process, and clock are already services, so each would need
a hand-written record around it, and the services type would no longer list a function's effects.

### A stomme error around every platform error

Wrap each failed file or process operation in a stomme error class. Rejected because no caller
tells these failures apart, and the platform error already names the operation and the path.

### The Effect test runner for Vitest

Write tests with `it.effect` and `layer` from `@effect/vitest`. Rejected because the style preset
rejects both forms: `vitest/no-standalone-expect` does not see `it.effect` as a test, and
`eslint/no-shadow` rejects the `it` that `layer` passes in. One helper that runs an `Effect` gives
the same result with plain Vitest.

### Effect 3

Use the previous major version. Rejected because version 4 is the stable major, and stomme has no
version 3 code to keep.
