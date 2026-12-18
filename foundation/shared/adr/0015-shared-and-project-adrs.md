# ADR 0015: Keep shared decisions in stomme and project decisions in the project

**Date**: 2026-12-18\
**Status**: Accepted

## Context

Every project that uses stomme shares some decisions, and each project also makes its own. A shared
decision that each project copies into its own `docs/adr/` exists in many places at once.

## Decision

Shared decisions live in the shared ADRs. A project's `docs/adr/` holds only its own decisions,
numbered on their own. A project links to a shared ADR and never copies it. Shared ADR numbers do
not follow a project's numbers.

## Consequences

Each shared decision has one copy, and a project's numbers never collide with the shared ones. A
reader opens a second folder to read a shared decision.

## Alternatives considered

Copying the shared decisions into each project lets a project read everything in one folder. The
copies drift apart, and each project fixes the same wording on its own.
