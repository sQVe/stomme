# ADR 0007: Vite Plus, pnpm, and tsc as the toolchain

**Date**: 2026-10-01\
**Status**: Accepted\
**Related**: [ADR 0003 (Toolchain and quality gates)](./0003-toolchain-and-quality-gates.md)

## Context

stomme's code is a pnpm workspace of TypeScript packages. One of them, stomme-style, is an
Oxlint configuration and plugin. Consumers run it through Vite Plus, which bundles Oxlint, Oxfmt,
and Vitest. Every stomme package must pass the style that stomme gives to consumers, so the
packages need the same tools consumers use.

Consumers use pnpm with a strict, non-hoisted tree, or Bun. A published package must load under
both.

## Decision

Every package under `packages/` uses pnpm, Vite Plus, and `tsc`.

These rules cover the packages. Repository-wide gates follow
[ADR 0003](./0003-toolchain-and-quality-gates.md).

pnpm's strict tree proves each package resolves its own dependencies. `pnpm-lock.yaml` is the only
lockfile, and `packageManager` pins the pnpm version. Vite Plus provides lint, format, and tests.
Each package lints itself with the full style preset through the `stomme-style` command, run
from the style package's source.

`tsc` builds JavaScript with declarations, one file per module, for each published package.
`packages/style` typechecks with `tsc`, while Effect packages typecheck with `effect-tsgo`
([ADR 0018](./0018-effect-in-stomme-code.md)). Each package has a `check` script that runs
typechecking, the style check, the format check, and tests. `packages/style` also builds and tests
its packed tarball under Node and Bun. `packages/cli` builds and tests its source under Node, while
the release gate tests the packed CLI. `packages/tasks` is private and has no build step.

## Consequences

### Positive

- Each package is checked with the tools and the strict install its consumers use.
- A style rule that does not work for stomme's own code fails in stomme first.

### Negative

- Packed package tests need the pnpm store or network access, and Bun on the path.
- Declaration files keep `.ts` import specifiers. TypeScript resolves them to the emitted `.d.ts`
  files, but other tools that read declarations may not.

## Alternatives considered

### Bun as runtime, package manager, and test runner

Use Bun instead of Node and pnpm across the workspace. Rejected because Bun loads TypeScript inside
`node_modules`, hiding the Node failure that shipping built JavaScript exists to avoid.

### Vite Plus for the build

Use `vp pack` for the build. Rejected because `tsc` already typechecks the source and emits one
file per module with declarations, keeping the plugin layout readable in `node_modules`.
