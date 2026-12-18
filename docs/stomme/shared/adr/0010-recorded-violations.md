# ADR 0010: Recorded violations with a stale check and a growth gate

**Date**: 2026-11-16\
**Status**: Accepted\
**Related**: [ADR 0003 (Owner folders, entry files, and file names)](./0003-owner-folders-and-file-names.md)

## Context

A project can adopt the shared rules while it still breaks some of them. Requiring every break to be
fixed before the first check passes keeps the rules out of old projects. Letting the check report
only new breaks is harder: a check needs a stable identity for each break and a baseline to compare
against.

One file can break one rule more than once. A stored path and rule alone cannot tell those breaks
apart, so an entry needs a third part that names the specific break. Problems that do not carry such
an identity cannot be recorded, because one entry would hide every break of that rule in the file.

The baseline must not let the list grow without review. A stored list in the project can change in
the same commit as the code it hides, so the check compares it with the target branch the change
will merge into.

## Decision

`stomme check` reads recorded breaks from `[[violations]]` entries in `stomme.toml`, and compares
the list with the target branch that the change will merge into. The
[ratchet guide](../ratchet.md#recorded-violations) holds the entry format and the checks.

### Stale entries

The [ratchet guide](../ratchet.md#stale-entries) holds the rules for stale entries.

### Growth against the target branch

The [ratchet guide](../ratchet.md#growth-against-the-target-branch) holds the rules for growth
against the target branch.

## Consequences

### Positive

- A project can adopt the shared rules before it fixes every existing break.
- A new break cannot be hidden by adding an entry in the same change.
- A fixed break leaves a stale entry that fails the check, so the recorded list shrinks with the
  code.
- The entry's key keeps one recorded break from hiding another break of the same rule in the same
  file.

### Negative

- Every recorded break needs a stable key.
- The check needs the target branch in the local Git repository, and CI must fetch it.
- The list does not shrink automatically. Removing a fixed break's entry is a manual edit.
- The target branch's entries are read without installation validation, so a target file that is
  otherwise broken can still provide a baseline.

## Alternatives considered

### Betterer's results file and ratchet

Betterer stores test results in a committed `.betterer.results` file that tracks issue locations
and hashes, failing CI when results regress. Rejected because keyed entries here provide a
hand-written identity per known break across shared rules, and comparing against the target branch
prevents a change from approving its own new break in the same commit.
