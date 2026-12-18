# ADR 0026: Let a layer replace only the default mechanisms

**Date**: 2026-12-18\
**Status**: Accepted

## Context

A framework can meet the principles of a shared rule through its own mechanism, such as its own
typed error channel. A project that uses that framework cannot also follow the default mechanism
without using two styles for one job. If a layer could replace any shared rule, every layer could
weaken the shared rules.

## Decision

A layer only adds or narrows rules. The one exception is a selected layer that replaces the default
mechanisms of a language guide, in a package that imports that layer's package. A replacement
changes how a rule is met, never what it requires. The [structure guide](../structure.md#layers)
holds the rules for layers, including when one layer may replace another layer's rule.

## Consequences

A project that uses such a layer follows the same principles without a second style. A layer cannot
override a shared rule to fit an incompatible choice. Two layers that replace the same default
conflict.

## Alternatives considered

Letting a layer replace any shared rule it does not fit would let every layer weaken a shared rule.
A default mechanism section limits a replacement to how a rule is met, not what it requires.
