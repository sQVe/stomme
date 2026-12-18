# ADR 0045: Fail a change that weakens tests

**Date**: 2026-12-18\
**Status**: Accepted

## Context

A test suite protects a change only while its cases keep running. A change can weaken the suite in
three ways that still compile and still pass the other tests: it skips a test, it hides a finding
behind a lint or type-check suppression, or it deletes a case. None of these is visible in the change's
own test run, because the weakened case no longer runs or no longer exists.

## Decision

`stomme check` reports one rule, `weakened-test`, for a change that adds a test skip, adds a lint,
type-check, or mutation-testing suppression, or deletes a test case, compared with the target branch.
`[[violations]]` cannot record these problems, so the change must be fixed. The
[ratchet guide](../ratchet.md) holds how a test case is identified.

## Consequences

One rule holds all forms, so a project cannot keep one form enforced and another recorded. A rename
shows as a deleted case, and a move stays allowed. The text rules are small and need no test-framework
dependency, but text matching misses forms that a real parser would see. The check cannot record an
accepted skip or suppression.

## Alternatives considered

Keyed `[[violations]]` exceptions for skips, suppressions, and deletions would let a project record
them. The recorded list exists for existing debt, and a new skip or deleted test is a choice in the
current change.

A dedicated parser for each test framework adds dependencies and one parser per framework. Bounded text
matching covers the common declarations, and the guide lists the gaps.
