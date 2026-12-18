# ADR 0043: Record existing violations in a list that only shrinks

**Date**: 2026-12-18\
**Status**: Accepted

## Context

A project can adopt the shared rules while it still breaks some of them. Letting the check report only
new breaks needs a stable identity for each break. One file can break one rule more than once, so a
stored path and rule alone cannot tell the breaks apart. A problem that carries no such identity cannot
be recorded, because one entry would hide every break of that rule in the file.

## Decision

`stomme check` reads recorded breaks from `[[violations]]` entries in `stomme.toml`. Each entry names a
path, a rule, and a key that names the specific break. The list may only shrink. A fixed break leaves
a stale entry, and the check fails on it until the entry is removed. An entry added in a change fails
too, as [ADR 0044](./0044-merge-base-comparison.md) says. The
[ratchet guide](../ratchet.md#recorded-violations) holds the entry format and the
[stale entry](../ratchet.md#stale-entries) rules.

## Consequences

A project can adopt the shared rules before it fixes every existing break. A fixed break fails the
check until its entry is removed, so the list shrinks with the code. Every recorded break needs a
stable key, and removing a fixed break's entry is a manual edit.

## Alternatives considered

Requiring every break to be fixed before the first check passes keeps the rules out of old projects.

Betterer's results file and ratchet store issue locations and hashes in a committed file. Keyed entries
give a hand-written identity per known break across shared rules, and comparing against the target
branch stops a change from approving its own new break.
