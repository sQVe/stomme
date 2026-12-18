# ADR 0009: Size and structure as review signals

**Date**: 2026-11-15\
**Status**: Accepted

## Context

A hard line limit does not show ownership. It forces splits of cohesive files, while a file under
the limit can still hold every feature.

Structure has the same problem. A check that matches file names cannot tell a family that needs a
folder from two files that share a word.

## Decision

Size limits and structure signals are review signals. Neither fails a check, a merge, or a review
step on its own.

### Size

The [coding guide](../coding.md#keep-functions-small) holds the size limits. No check fails on these
limits.

### Structure

The [structure guide](../structure.md#structure-signals) holds the structure signals. No check fails
on these signals.

## Consequences

### Positive

- Cohesive files stay whole, and size still prompts a review.

### Negative

- Without a failing check, the size signals depend on review and can drift.

## Alternatives considered

### A hard line limit in the check

Make the check refuse files over 500 lines. Rejected because a count does not show ownership, and it
forces splits of cohesive files.
