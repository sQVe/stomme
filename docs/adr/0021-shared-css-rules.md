# ADR 0021: Share CSS rules as an opt-in Stylelint config

**Date**: 2026-12-22\
**Status**: Accepted

## Context

Several projects write their own CSS, and Oxlint does not check it. Each project would otherwise
set up Stylelint itself, and the copies would drift. Most projects write no CSS, so they should not
install or configure anything for it. Projects also differ in class names, tokens, and colors.

## Decision

`@sqve/stomme-style` exports one Stylelint config, and `stomme-style --css` runs Stylelint with the
project's config. A project opts in with the flag, a config file that extends the shared one, and
the two Stylelint packages.

- The shared config holds Stylelint's standard rules, a nesting limit of one level, one import
  notation, and the demand that each disable comment is needed and gives a reason.
- A standard rule that a project must be free to set differently is off, as
  [ADR 0008](./0008-zero-configuration.md) requires. These are the class name pattern, the hex
  color length, and the blank lines around custom properties. Projects add their own rules in their
  config file.
- The check and the fix run inside the existing style command, so the full check covers CSS without
  a new step.
- Stylelint and its standard config are optional peer dependencies. Editors and the command then use
  the project's one copy, and other projects install neither. They follow semantic versioning, so
  the peers accept compatible versions instead of the exact pins that
  [ADR 0011](./0011-exact-pins.md) sets for the alpha Oxlint plugin API.

## Consequences

Projects get the same CSS rules and keep control of their design. A project that does not pass
`--css` runs the same style check as before.

Opting in takes three edits. A project that adds the config but forgets the flag gets editor
diagnostics and no check. A project can also turn a shared rule off in its own config, and only
review catches that.

## Alternatives considered

A separate package could depend on Stylelint directly, so a project would install one package. It
would add another release, another first publish, and a second command for one config file.

A `css` layer would sync the guide only to projects that select it. Layers add rules for one
framework, as [ADR 0005](./0005-languages-and-layers.md) decides, and CSS is not a framework.

Running Stylelint whenever a project has a Stylelint config needs no flag. It would change the check
of a project that uses Stylelint without the shared rules, and a deleted config file would turn the
check off without a message.

A plugin that prefers nesting only compares neighboring rules, so it misses most cases. The
standard nesting limit covers the part that can be checked.
