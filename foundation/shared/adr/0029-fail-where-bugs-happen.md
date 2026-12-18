# ADR 0029: Fail where a bug happens

**Date**: 2026-12-18\
**Status**: Accepted

## Context

A bug is a state that the code assumes cannot happen. If every caller must check for it, impossible
states spread checks through the code. If a bug is reported as an outcome, it reads like something a
caller may handle.

## Decision

Fail where the bug happens, and never report a bug as an outcome that a caller branches on. Run checks
for impossible states in every build, and never use them to check input. The
[coding guide](../coding.md#handle-failures) holds the rules.

## Consequences

A bug fails where it happens, in every build. Checks that run in release builds must stay cheap.

## Alternatives considered

Typed results for every failure, bugs included, spread checks for impossible states through every
caller, and a bug would read like an expected outcome.

Assertions that run only in debug builds let a broken state in a release build go on silently and fail
later, far from its cause.
