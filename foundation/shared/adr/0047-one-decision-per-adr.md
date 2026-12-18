# ADR 0047: Record one decision per ADR

**Date**: 2026-12-18\
**Status**: Accepted

## Context

An ADR that holds several choices changes whenever one of them changes. When one choice reverses,
the whole ADR is replaced, including the choices that still hold. A reader also cannot tell which
reason supports which choice.

## Decision

Each ADR records one decision. Choices that can be reversed on their own get separate ADRs, even
when they come from one discussion. Because a replacement ADR states the whole current rule, an ADR
needs no Supersedes or Related line, and its metadata is Date and Status only. The
[documentation guide](../documentation.md#keeping-adrs-current) holds the rules.

## Consequences

Reversing one choice replaces one short ADR and leaves the others as they are. Each reason sits
beside its choice. One discussion can produce several ADRs, so a reader opens more files to see a
whole area. The index groups ADRs by area to help.

## Alternatives considered

Merging the ADRs that hold parts of one decision into one ADR keeps a whole area in one file. Each
merge bundles choices again, so one reversal replaces choices that still hold. Supersedes and
Related lines name other ADRs, and those links break when the named ADRs are retired.
