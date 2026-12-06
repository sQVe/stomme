# ADR 0012: Effect for errors and services under the `effect` layer

**Date**: 2026-12-06\
**Status**: Accepted\
**Related**: [ADR 0005 (Typed results, throws for bugs, and parsing once)](./0005-results-and-parse-once.md),
[ADR 0006 (Narrow side effects, as records of functions by default)](./0006-side-effect-records.md),
[ADR 0007 (Test placement, names, and fakes)](./0007-test-placement-and-fakes.md)

## Context

This ADR applies only to a package of a project that selects the `effect` layer, where the
package's source imports `effect` or an `effect/*` module.

Effect carries typed failures in an error channel, and it provides side effects as services through
layers. It meets the principles of ADRs 0005 and 0006, but not their default mechanisms. A layer is
a service container, which the default mechanism of ADR 0006 forbids. Code that used Effect and
also kept the default mechanisms would have two error styles and two ways to pass an effect.

A project can mix packages that use Effect with packages that do not, so the layer cannot apply to
the whole project.

## Decision

The `effect` layer replaces the default mechanisms of ADRs 0005 and 0006 with Effect, in every
package that imports `effect` or an `effect/*` module. The `effect` layer's guide lists its rules.

### Where Effect applies

A function that does I/O, or that fails in a way its caller handles, returns an `Effect`. Its full
type shows what it can fail with and which services it reaches. A function whose body is a
generator is defined with `Effect.fn`, so each call gets a named span and stack frame. Domain
calculations stay plain functions, so most rules are tested without Effect. Only an entry point and
tests run an `Effect`.

The `effect` package ships docs for agents, and the guide points to them. Where they differ from
the guide, the guide wins.

### Errors

A failure that a caller branches on is a `Schema.TaggedError` class in the error channel. A schema
error can be encoded where it crosses a boundary, such as an HTTP API or an RPC, and it is the form
Effect's own docs use. A failed platform operation stays the platform's error, because its message
already names the operation and the path. Wrap it only when a caller branches on the wrapped
condition.
A bug is a defect, outside the error channel, so a caller never handles a bug as an outcome. Effect
Schema parses untrusted data once, where it enters.

### Services

A side effect is a service that code yields where it uses it, so the services type lists a
function's effects. The entry point provides the layers once. In the `ui` and `app` roles, a layer
that requires `effect` may replace this rule, because a UI component can own a service's lifetime.

### Tests

Tests run an `Effect` with plain Vitest through one shared helper. Code that touches files runs
against a scoped temporary directory and the real platform layer. A test fakes one service operation
only for an outcome the real boundary cannot produce.

## Consequences

### Positive

- A signature shows a function's failures and its side effects, and the compiler checks both.
- File access, processes, and the clock come from one library.
- The principles of ADRs 0005 and 0006 hold unchanged.

### Negative

- A reader must know generators and Effect's three type parameters to follow I/O code.
- Effect is a large dependency, and its major versions rename API.
- A project with Effect and plain packages follows two mechanisms, one per package.

## Alternatives considered

### Effect with records of functions

Use Effect for errors, and pass side effects as the records of the default mechanism. Rejected
because Effect's file system, process, and clock are already services, so each would need a
hand-written record around it, and the services type would no longer list a function's effects.

### `Data.TaggedError` for every failure

Rejected because its errors cannot be encoded, so an error that later crosses a boundary would
need a second class.

### An error class around every platform error

Wrap each failed file or process operation in a project error class. Rejected because no caller
tells these failures apart, and the platform error already names the operation and the path.

### The Effect test runner for Vitest

Write tests with `it.effect` and `layer` from `@effect/vitest`. Rejected for two reasons:

- The Vitest bans in the shared style preset do not see `it.effect.only` and `it.effect.skip`, so a
  focused or skipped test would pass the check. `vitest/no-standalone-expect` can learn the
  `it.effect` forms, but `vitest/no-focused-tests` and `vitest/no-disabled-tests` take no options.
- A `layer` shared by a whole suite provides every service to every test, while a test may fake
  only the one operation the real boundary cannot produce.

Revisit this when a project needs `TestClock` and the preset can ban the focused and skipped forms.

### The layer for the whole project

Apply the `effect` layer to every package of a project that selects it. Rejected because a project
can keep packages that do plain I/O, and they would break every Effect rule.
