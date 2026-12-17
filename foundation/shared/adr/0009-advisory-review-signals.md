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

- Review test files over 1,000 lines and other files over 500 lines. Review functions over
  60 lines or with more than four parameters.
- Split by responsibility, not to meet a count. Do not split an exhaustive `switch` only to meet a
  limit.
- No check fails on these limits.

### Structure

- When four or more production files in one folder share a noun, review asks whether they form an
  owner that needs its own folder. The noun is the first camelCase word of the file name. Tests,
  fixtures and test support do not count, and a folder that already has the noun's name ends the
  signal.
- `stomme signals` lists these families, and `stomme signals --json` prints them for a review tool
  to read. Review runs it and treats each family as a question, not a finding.
- A pure decision file beside its owner, such as `verifyDecisions` beside `verify`, never forces a
  folder.
- For shared code, review traces each export to its production callers. Code with one production
  caller moves back to that caller.
- For running state, such as a timer, a queue, or an open handle, review names the owner that starts
  and stops it.
- No check fails on these signals.

## Consequences

### Positive

- Cohesive files stay whole, and size still prompts a review.

### Negative

- Without a failing check, the size signals depend on review and can drift.

## Alternatives considered

### A hard line limit in the check

Make the check refuse files over 500 lines. Rejected because a count does not show ownership, and it
forces splits of cohesive files.
