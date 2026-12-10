# Architecture decision records

Record lasting decisions and the reasons behind them, not how a feature works.

## Before writing

Follow [shared ADR 0001](../stomme/shared/adr/0001-documentation-scope.md) for documentation scope. Before opening the
[template](./TEMPLATE.md), answer:

- What choice are we making, and what lasting reason stands behind it?
- What credible alternative did we consider, and why did we reject it?

If the answers only restate what the code does, do not write an ADR. Code and tests hold behavior. A
feature change does not require a new document.

Use a title that names the choice, and state that choice in the first sentence of the Decision
section. Give each rejected or deferred alternative its own heading under Alternatives considered.
An ADR is not a feature summary, implementation plan, or acceptance checklist.

A new ADR is Accepted. Merging its PR is the approval, so there is no Proposed stage.

## Keeping ADRs current

An ADR states the current decision. When its details change, edit it in place. Supersede it only
when the core choice reverses. The new ADR then states the whole current rule and has a Supersedes
line that names the old ADR without a link. Delete the old file, and add a row for it to the Retired
table. Numbers are never reused. To read a retired ADR, run `git show <commit>:docs/adr/<file>` with
the commit in its row.

## Index

### Purpose

- [0002: One versioned foundation for every project](./0002-purpose-and-design.md)
- [0005: Separate languages, framework layers, and roles](./0005-languages-and-layers.md)
- [0013: Publish a pinned guide bundle for consumers without a project](./0013-consumer-guides.md)
- [0014: Compose new projects from owned starter files](./0014-starter-files.md)
- [0015: Generate Herdr declarations from a pinned herdr-app](./0015-herdr-declarations-and-pin.md)

### Project and toolchain

- [0003: Toolchain and quality gates](./0003-toolchain-and-quality-gates.md)
- [0017: Review pull requests with Open Code Review](./0017-open-code-review.md)
- [0018: Use Effect for errors and services in stomme's own code](./0018-effect-in-stomme-code.md)
- [0019: Store the full check in stomme.toml as an argument list](./0019-full-check-in-stomme-config.md)

### TypeScript packages

- [0007: Vite Plus, pnpm, and tsc as the toolchain](./0007-toolchain.md)
- [0008: Zero configuration, with every rule on](./0008-zero-configuration.md)
- [0009: One environment switch for house rules](./0009-house-rule-switch.md)
- [0010: Ship built JavaScript](./0010-built-javascript.md)
- [0011: Exact tool pins and dependency kinds](./0011-exact-pins.md)

### Releases

- [0012: Release every package from one gated tag](./0012-release-train.md)
- [0016: Pin the sync workflow by release commit](./0016-pin-the-sync-workflow-by-release-commit.md)
- [0020: Distribute the CLI as an npm package](./0020-npm-distribution.md)

## Retired

| ADR | Title | Replaced by | Last commit |
| --- | ----- | ----------- | ----------- |
| 0001 | Documentation scope | [Shared ADR 0001](../stomme/shared/adr/0001-documentation-scope.md) | `a9ab5247` |
| 0004 | A Rust coding guide adapts Tau's coding rules | None | `e327995` |
| 0006 | Check the shared Rust lint policy as a floor | None | `e327995` |
