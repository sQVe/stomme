# ADR 0004: Shared roles, TypeScript, and framework layers

**Date**: 2026-11-15\
**Status**: Accepted\
**Related**: [ADR 0002 (Capability modules with a project-owned import table)](./0002-capability-modules.md)

## Context

Language, framework, and application shape are independent choices. A project can combine
frameworks, or provide both a desktop app and a command line tool. Treating each combination as one
category would make the shared rules grow with combinations rather than with the rules they hold.

Some parts recur in every project with the same shape: the core that holds the domain, the user
interface, the command line entry, and so on. When each project names these parts its own way, a
shared rule such as "the command line does not depend on UI code" cannot name them.

Capabilities differ from project to project. A shared name for a capability would fit some projects
and mislead others.

## Decision

Each project declares an unordered set of framework layers and paths for its shared roles in
`stomme.toml`. Shared rules name roles and languages. Capability names stay with the project.

### Roles

The shared roles are exactly `core`, `ui`, `kit`, `app`, and `cli`. The role list is closed, so a
shared rule can rely on it. Adding a role is a change to this ADR. The
[structure guide](../structure.md#roles) holds the rules for each role and for the import check
between role paths.

### Language

TypeScript is the only supported language. `stomme.toml` has no `language` field.

### Layers

A framework layer adds rules for one framework. A project selects its layers as an unordered set.
The [structure guide](../structure.md#layers) holds the rules for combining layers.

Rejecting an unknown or repeated layer, and a layer without a required layer, keeps fallback
behavior from hiding invalid shared rules.

## Consequences

### Positive

- Projects can combine frameworks without a new category for every combination.
- Shared rules can say which roles may depend on which, and every project reads them the same way.
- A project with roles and no module rows still has its role directions checked.
- Roles describe the shape of a project without a second declaration of the same choice.

### Negative

- Project owners must list required layers themselves.
- Layers cannot override shared rules to fit an incompatible choice, apart from a marked default
  mechanism and a layer rule that allows its replacement.

## Alternatives considered

### One kind per project

Give each language, framework, and shape combination one kind. Rejected because it mixes independent
choices and needs a new kind for each new combination.

### Free role names per project

Let each project name its own roles. Rejected because shared rules could then not name the parts
they constrain, such as the rule that the command line uses no UI code.

### Role folder names

Require a role's folder to be named after the role or to end with `-<role>`. Rejected because
projects that map a role to `src` had to record an exception, and the `[roles]` table already names
each role's path.

### Shared capability names

Add shared names for common capabilities, such as a store or a sync module. Rejected because
capabilities differ across projects, and a shared name would fit some projects and mislead others.

### Layers that replace any shared rule

Let a layer replace any shared rule it does not fit. Rejected because every layer could then weaken
a shared rule. A marked default mechanism limits a replacement to how a rule is met, not what it
requires.

### Ordered layers where the last one wins

Let later layers override earlier rules. Rejected because order would change meaning and could
silently weaken shared rules.
