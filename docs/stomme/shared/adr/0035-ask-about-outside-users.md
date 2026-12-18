# ADR 0035: Ask before changing a surface that outside users may use

**Date**: 2026-12-18\
**Status**: Accepted

## Context

Some surfaces have users the agent cannot see. Users type commands and write config files, other
programs use published packages, and one version of a program reads data that another version saved.
Deleting the old path on these surfaces breaks something outside the checkout.

## Decision

Ask before choosing when something outside the repository may use the old surface. That covers a
published package, API, or CLI; a user config file; or data an earlier version saved. A repository
package with outside users still counts as published. A project decision that already settles
compatibility needs no question. The
[coding guide](../coding.md#drop-backwards-compatibility-by-default) holds the rules.

## Consequences

Changes do not break outside users silently, and the agent does not guess in either direction.
Agents may ask about surfaces that have no outside users, such as internal caches. An instruction
cannot stop an agent from claiming that an outside user might exist.

## Alternatives considered

Always deleting the old path, even on published surfaces, breaks outside users without warning.
