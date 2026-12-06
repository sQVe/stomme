# ADR 0019: Store the full check in stomme.toml as an argument list

**Date**: 2026-12-06\
**Status**: Accepted\
**Related**: [ADR 0014 (Compose new projects from owned starter files)](./0014-starter-files.md)

## Context

Each project needs one command that runs its full check. The managed `AGENTS.md` block needs to
show it in a form that a reader can run. Both uses need the same command and argument boundaries.

## Decision

Require each project to declare its full check in the top-level `full_check` array in `stomme.toml`.
The first string names the executable and must be non-empty. The remaining strings are its
arguments in order. An empty argument and literal characters such as `*` keep their meaning.
The command forbids line breaks so it fits on one line in the managed block. Process arguments
cannot contain NUL bytes, so the schema rejects those too.

Use the parsed list for both execution and the managed `AGENTS.md` block. Quote arguments when
displaying the command so copying it into a shell preserves the argument boundaries and values.

## Consequences

### Positive

- `stomme check` validates the full check with the rest of the project configuration.
- Projects can run and document their full check without depending on another tool's config.

### Negative

- A project that needs shell syntax such as pipelines must put it in a script the command calls.

## Alternatives considered

### Keep the command in Tau's configuration

Read Tau's argument list from its own file. Rejected because every stomme project would need a
Tau config before it could declare its check.

### Store a shell command string

Store the command as a string that a shell parses at run time. Rejected because argument boundaries
and wildcard expansion would depend on the shell and its quoting rules.
