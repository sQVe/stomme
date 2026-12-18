# ADR 0026: Let a layer replace only the default mechanisms

**Date**: 2026-12-18\
**Status**: Accepted

## Context

A framework can meet the principles of a shared rule through its own mechanism, such as its own
typed error channel. A project that uses it cannot also follow the default mechanism without two
styles for one job. If a layer could replace any shared rule, every layer could weaken the shared
rules.

## Decision

A layer only adds or narrows rules, with two exceptions. One selected layer may replace the default
mechanisms that a language guide scopes to packages without that layer, in a package that imports
that layer's package. A layer may replace another layer's rule where that rule allows it. At most
one selected layer replaces each default, and each rule has one owner and one ID. A replacement
changes how a rule is met, never what it requires. The [structure guide](../structure.md#layers)
holds the rules for layers.

## Consequences

A project that uses such a layer follows the same principles without a second style. A layer cannot
override a shared rule to fit an incompatible choice. Two layers that replace the same default
conflict.

## Alternatives considered

Letting a layer replace any shared rule it does not fit would let every layer weaken a shared rule.
A default mechanism section limits a replacement to how a rule is met, not what it requires.
