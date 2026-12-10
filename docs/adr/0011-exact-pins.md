# ADR 0011: Exact tool pins and dependency kinds

**Date**: 2026-10-01\
**Status**: Accepted

## Context

Oxlint's JS plugin API is alpha and has no semver promise. A minor release can break the plugin or
Stylistic. Oxlint resolves `jsPlugins` specifiers from the consumer's config. Under pnpm, a
consumer cannot resolve the dependencies of a package it installed.

The `stomme-style` command must run the consumer's Vite Plus. A second copy could load a
different Oxlint than the one the consumer's editor uses.

## Decision

stomme-style pins `vite-plus`, `@stylistic/eslint-plugin`, `@oxlint/plugins`, `oxlint`, and
`vitest` to exact versions.

### Dependency ownership

- `vite-plus` is an exact peer dependency. The consumer owns it, and the `stomme-style` command
  must use the consumer's copy.
- `@stylistic/eslint-plugin` is an exact dependency. The config passes its absolute path to Oxlint,
  resolved from the package, so pnpm and Bun consumers need not install it.
- `@oxlint/plugins` is an exact dependency because the plugin's declaration files import its types.
- `toml-eslint-parser` is an exact dependency of the CLI and the `stomme-imports` plugin. Both
  packages ship the same module table reader. It keeps module names in source order, including
  numeric names. The config passes the plugin's absolute path to Oxlint, so consumers need not
  install it separately.
- Vite Plus ships its own type-aware linter, so stomme-style pins none.
- `oxlint` and `vitest` are exact development dependencies. Vite Plus depends on exact versions of
  both. Rule tests must use the same Oxlint and Vitest versions as consumers.

### Version alignment and loading

`oxlint`, `vitest`, and `@oxlint/plugins` match the versions Vite Plus declares,
and a test fails when they differ. The `stomme-style` plugin loads by absolute path from the
package, under the name `stomme-style`.

A Vite Plus upgrade requires a stomme-style release. All pins change together and must pass
the full check.

## Consequences

### Positive

- Consumers get a tested combination of tools.

### Negative

- Consumers must use the Vite Plus version stomme-style pins and wait for a package release to
  upgrade it.

## Alternatives considered

### Version ranges

Use semver ranges such as `^` for the style toolchain dependencies. Rejected because an alpha API
change would reach consumers without a stomme-style release.

### Consumers install Stylistic

Declare `@stylistic/eslint-plugin` as a peer dependency and require consumers to install it.
Rejected because it breaks zero configuration.
