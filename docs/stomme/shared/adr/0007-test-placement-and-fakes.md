# ADR 0007: Test placement, names, and fakes

**Date**: 2026-11-15\
**Status**: Accepted\
**Related**: [ADR 0002 (Capability modules with a project-owned import table)](./0002-capability-modules.md),
[ADR 0006 (Narrow side effects, as records of functions by default)](./0006-side-effect-records.md)

## Context

Agents copy nearby files, so each unwritten test pattern spreads. When tests have no predictable
home, a reader cannot find the test for a module, and two agents write two tests for one behavior.

A test that fakes a module instead of its boundary breaks when the module's internals change, even
when its behavior does not. A test that reads a list of calls breaks when the call order changes.

## Decision

A test sits beside the code it owns and is named after that owner, every case lives in one decision
table, and tests fake only an I/O boundary.

### Placement and names

The [testing guide](../testing.md#placement-and-names) holds the rules for placement and names.

### One home per behavior

The [testing guide](../testing.md#one-home-per-behavior) holds the rules for one home per behavior.

### Fakes and assertions

The [testing guide](../testing.md#fakes-and-assertions) holds the rules for fakes and assertions.

### Fixtures and support files

The [testing guide](../testing.md#fixtures-and-support-files) holds the rules for fixtures and
support files.

## Consequences

### Positive

- A reader finds the test for a module beside it, and finds shared support in one place.
- A behavior change breaks the tests of one module instead of its callers.
- Shared fakes replace private copies of the same boundary.

### Negative

- Faking only boundaries makes some tests set up more of the real module.

## Alternatives considered

### A nested `tests/` tree

Group support files in subfolders of `tests/` by feature. Rejected because suffixes in a flat folder
give the same grouping, and agents place files in a flat folder more reliably.

### Mock each module

Replace a module's collaborators with mocks. Rejected because the tests would pin internal calls
instead of behavior, and break on every refactor.

### No written rule

Keep the current practice and let reviewers correct files one by one. Rejected because agents copy
nearby files, so each unwritten pattern spreads.
