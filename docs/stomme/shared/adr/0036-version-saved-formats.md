# ADR 0036: Version each saved format

**Date**: 2026-12-18\
**Status**: Accepted

## Context

A strict reader rejects fields it does not know, so an older program fails on a record that a newer one
saved. Without a format version, the reader cannot tell a newer record from a broken one.

## Decision

Each saved record format has its own version in a `version` field, and any change to the saved fields
changes it. Readers stay strict and reject unknown fields. A reader classifies each record by version.
It reads the current and the previous supported versions, and skips the others with a notice that names
the fix. The [compatibility guide](../compatibility.md#version-each-saved-format) holds the rules, and
the [testing guide](../testing.md#fixtures-and-support-files) holds the rule for their fixtures.

## Consequences

A newer record cannot break unrelated work in an older program, and its notice names the fix. Every
format change drops that record type from older programs, even when it only adds a field.

## Alternatives considered

Strict readers with no format version cannot tell a newer record from a broken one, so they can only
report a failure with no fix.

Readers that accept unknown fields would read records whose meaning changed, and act on them.
