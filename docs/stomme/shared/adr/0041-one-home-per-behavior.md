# ADR 0041: Test each behavior in one place

**Date**: 2026-12-18\
**Status**: Accepted

## Context

When a behavior has no single home, two agents write two tests for it, and a change to it breaks both.
A shared module that every caller tests again makes one change break many tests.

## Decision

Every case of one decision lives in one decision table. An adapter test holds one case per outcome kind
and its side effects. A shared module's behavior is tested once, in that module, and not again through
its callers. The [testing guide](../testing.md#one-home-per-behavior) holds the rules.

## Consequences

A behavior change edits one test place. A caller test cannot cover a shared module's own cases, so
those cases need the module's own tests.

## Alternatives considered

Testing a shared module again through each caller writes the same case several times, and one behavior
change breaks every copy.
