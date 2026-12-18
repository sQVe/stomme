# Ratchet guide

`stomme check` compares the working tree against the target branch and fails with `weakened-test`
when a change weakens tests. See [ADR 0011](./adr/0011-weakened-test-ratchet.md) for the design
reasons.

`stomme check` also reads recorded breaks from `[[violations]]` entries in `stomme.toml` and
compares them with the target branch. See [Recorded violations](#recorded-violations) and
[ADR 0010](./adr/0010-recorded-violations.md) for the design reasons.

## What the check reports

`stomme check` reports four forms of test weakening:

- Adding a test skip (`it.skip`, `test.skip`, `describe.skip`, `suite.skip`, `xit`, `xtest`,
  `xdescribe`, `.skip.each`, `@effect/vitest` `.skip` forms, or property test `.skip` forms such as
  `prop.skip`, `it.prop.skip`, `it.skip.prop`, and `it.effect.prop.skip`).
- Adding a todo (`it.todo`, `test.todo`, `describe.todo`, `suite.todo`, the `@effect/vitest` `.todo`
  forms, or a chain such as `it.concurrent.todo`).
- Adding a lint, typecheck, or mutation-testing suppression (`eslint-disable`, `oxlint-disable`,
  `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, or `Stryker disable`).
- Deleting an existing test case.

Added skips, todos, and suppressions are matched by prefix on each trimmed added line. Text that only
mentions a marker later on the line is ignored.

Detection uses bounded text matching on added lines and test declarations in both trees, not a
framework-specific parser.

The check scans `.ts`, `.tsx`, `.mts`, and `.cts` files relative to the project folder. It skips
declaration files, hidden folders, and `node_modules`, `vendor`, `target`, `dist`, `fixtures`, and
`skeleton` folders.

## How a test case is identified

The check identifies each test case by its file path and quoted first-argument name. It matches
lines starting with standard test calls (`it`, `test`, `xit`, `xtest`, and `.skip`/`.only`
variants), `@effect/vitest` calls (`it.effect`, `it.live`, `it.scoped`, `it.scopedLive`, and
`.skip`/`.only` variants), or property test calls (`prop`, `it.prop`, `test.prop`, `it.effect.prop`,
`it.live.prop`, `it.scoped.prop`, `it.scopedLive.prop`, and `.skip`/`.only` variants). When the call
line ends at `(`, it reads the quoted name from the next line. Computed names such as
`'case ' + suffix` are ignored.

Ordinary code can also call a function named `prop`. The check counts `prop` without `it` or `test`,
and forms such as `effect.prop`, only in a `.test` or `.spec` file or a file that names
`@effect/vitest`.

A base test case counts as deleted when no current case in the same file shares its name. One added
case with the same name elsewhere in the diff exempts one deleted case. Moving a test to another
file passes, while renaming a test counts as a deletion. A deleted case is reported at its line in
the merge base.

Property tests and other tests count apart. Replacing one with the other counts as a deletion, even
when the name stays.

## Approving a deleted case

When a pull request removes a behavior and its tests, add the `stomme:deleted-tests` label to the
pull request. `stomme check` reads pull request labels from the GitHub event payload in
`GITHUB_EVENT_PATH`, with no token or network call, and ignores deleted-case problems only. Added skips, todos, and suppressions still fail. Local runs have no pull
request payload, so deleted cases still fail locally.

Configure pull request workflows that run `stomme check` with `labeled` and `unlabeled` triggers so
label changes re-run the check:

```yaml
on:
  pull_request:
    types: [opened, synchronize, reopened, labeled, unlabeled]
```

A pull request that edits its own workflow can set `GITHUB_EVENT_PATH` and approve its deletions,
as such an edit can bypass any check the workflow runs. Review workflow changes.

## Target branch resolution

The check compares against the merge base of `HEAD` and the target ref
([ADR 0010](./adr/0010-recorded-violations.md)). If the target ref does not resolve or shares no
history with `HEAD`, `stomme check` reports a problem naming the ref and fails. A `git` failure
also fails the run; the gate never skips silently.

A repository with no commits yet reports nothing. In CI, fetch the target branch (`fetch-depth: 0`
in `actions/checkout`).

## Oxlint overrides and unused directives

Oxlint `overrides` can turn rules off for matching files, and Oxlint alone does not stop new
overrides unless a project adds a shrink-only test for its override list. With
`reportUnusedDisableDirectives` enabled, Oxlint flags stale disable comments, but it does not block
new active directives or deleted tests.

## What this check misses

Catch these cases in review:

- Conditional skips such as `it.skipIf(...)` or `it.runIf(...)`.
- Multi-line computed names where the operator starts on the next line (the check reads the string
  as the case name, such as `case ` for `it('case '` followed by `+ suffix`).
- Block-comment `/* @ts-ignore */`.
- Config-level suppressions such as Oxlint overrides, Vitest `exclude`, or CLI test flags.
- Table-driven tests such as `it.each`, and multi-line declarations whose name is neither on the
  call line nor on the line immediately after `(`, such as a name separated from the call by a
  comment or blank line.
- Emptied test bodies that keep their names.
- Untracked files never added to the Git index.

## Recording a problem

`weakened-test` problems carry no key, so `[[violations]]` cannot record them. Fix the change
instead.

## Recorded violations

A project that adopts these rules may record its current violations by path and rule in a bounded
field in `stomme.toml`. The list may only shrink.

`stomme check` reads recorded breaks from `[[violations]]` entries in `stomme.toml`. Each entry has
the required string fields `path`, `rule`, and `key`, and matches one problem when all three are
equal. An unknown rule ID, a missing or extra field, or two equal entries is a broken installation
that names the entry. Only keyed problems match an entry.

### Stale entries

On a valid installation, the check drops each problem that an entry matches. Each unmatched entry
produces a `violation-stale` problem at `stomme.toml` naming its `path`, `rule`, and `key`. A fixed
break therefore fails until its entry is removed. An entry for a rule the CLI does not check (such
as a plugin-owned or unenforced rule) is never stale, because the CLI reports no problem to match
it.

### Growth against the target branch

When the list is not empty, the check reads `stomme.toml` from the target branch with `git` in the
project root. `check --base <ref>` names the ref. Without the flag, the check uses the
remote-tracking ref `refs/remotes/origin/<GITHUB_BASE_REF>` when `GITHUB_BASE_REF` is set and not
empty, and `refs/remotes/origin/main` otherwise. The full ref keeps a tag named `origin/<name>` from
replacing the fetched target. GitHub Actions sets `GITHUB_BASE_REF` in pull request runs. An empty
value counts as unset, because GitHub sets it to an empty string on push and schedule runs.

The check reads the file at the merge base of `HEAD` and the target ref, where the change forked.
Entries added or removed on the target branch after that commit belong to other changes, so a
branch behind the target or a release tag compares only its own work.

This gate and `weakened-test` share one resolved target. If the ref does not resolve or shares no
commit with `HEAD`, `stomme check` reports one `weakened-test` problem naming the ref and asking
the reader to fetch it. A folder outside a repository, or a repository with no commits yet, has no
target so both gates report nothing. A `git` failure fails the run with its cause and never skips
this gate. If the target branch has no `stomme.toml`, the project is adopting the rules and the
gate reports nothing.

The check reads only the target `violations` array as `(path, rule, key)` strings. It ignores every
other field and does not validate the target installation. Invalid TOML or an entry without three
strings produces one `violation-growth` problem naming the ref. Each current entry that the target
list lacks produces one `violation-growth` problem naming the entry. This catches an added entry and
an entry the target branch removed.

An empty list never reads the target `stomme.toml`. A project's CI must fetch the target branch before it
runs the check. With `actions/checkout` this means `fetch-depth: 0`. A project needs no flag or
wrapper to pass the base.

Every recorded break needs a stable key, so a rule without keys cannot have recorded breaks.
