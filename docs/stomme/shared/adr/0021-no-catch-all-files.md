# ADR 0021: Add no catch-all files

**Date**: 2026-12-18\
**Status**: Accepted

## Context

A file such as `types`, `utils`, `helpers`, or `common` collects code that has no owner. Every slice
adds to that file, so parallel branches conflict there. A reader also cannot tell who owns the code
in it.

## Decision

Do not add `types`, `utils`, `helpers`, or `common` files. Do not add a file that only re-exports,
except a module's entry file. Do not split a module by kind of code, such as `types`, `handlers`,
and `parsers`. Code lives with the owner it serves. The
[structure guide](../structure.md#no-catch-all-files) holds the rules.

## Consequences

A reader finds a feature by its noun, and parallel slices for different owners conflict less. One
feature spans several small files, so a change opens more files.

## Alternatives considered

Splitting by kind of code spreads one feature across every file, and a shared `types` file becomes a
catch-all.
