# ADR 0008: Drop backwards compatibility by default

**Date**: 2026-11-15\
**Status**: Accepted

## Context

Agents add backwards compatibility without being asked: a deprecated alias next to a renamed
function, an optional parameter for the old call shape, or a branch that still reads an old config
key. When every caller is in the repository, these paths serve no one, and nobody removes them later.

Some surfaces have users the agent cannot see. Users type commands and write config files, other
programs use published packages, and one version of a program reads data that another version saved.
Deleting the old path on these surfaces breaks something outside the checkout.

A strict reader rejects fields it does not know, so an older program fails on a record that a newer
one saved. Without a format version, the reader cannot tell a newer record from a broken one.

## Decision

When an interface changes, update its callers in the repository and delete the old path. Ask first
when something outside the repository may use the old surface, and version each saved format that
the program reads back.

### Delete the old path

The [coding guide](../coding.md#drop-backwards-compatibility-by-default) holds the rules for deleting
the old path.

### Ask when an outside user may exist

The [coding guide](../coding.md#drop-backwards-compatibility-by-default) holds the rules for asking
when an outside user may exist.

### Version each saved format

The [compatibility guide](../compatibility.md#version-each-saved-format) holds the rules for
versioning saved formats, and the [testing guide](../testing.md#fixtures-and-support-files) holds
the rule for their fixtures.

## Consequences

### Positive

- Internal renames leave no dead paths.
- Outside users are not broken silently, and the agent does not guess in either direction.
- A newer record cannot break unrelated work in an older program, and its notice names the fix.

### Negative

- Agents may ask about surfaces that have no outside users, such as internal caches.
- An instruction cannot stop an agent from claiming that an outside user might exist.
- Every format change drops that record type from older programs, even when it only adds a field.

## Alternatives considered

### Keep compatibility by default

Keep the old path on every change. Rejected because, although it protects outside users, it leaves
dead paths in every internal rename.

### Always delete the old path

Delete the old path even on published surfaces. Rejected because it breaks outside users without
warning.

### Strict readers without a version

Keep strict readers with no format version. Rejected because a reader cannot tell a newer record from
a broken one, so it can only report a failure with no fix.

### Accept unknown fields

Let readers ignore fields they do not know. Rejected because old readers would read records whose
meaning changed, and act on them.
