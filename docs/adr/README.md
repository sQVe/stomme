# Architecture decision records

Each ADR records one decision and why it matters. Give separate records to choices you can reverse
on their own, even when they come from the same discussion.

## Index

### Purpose

- [0002: One versioned foundation for every project](./0002-purpose-and-design.md)
- [0005: Separate languages, framework layers, and roles](./0005-languages-and-layers.md)
- [0013: Publish a pinned guide bundle for consumers without a project](./0013-consumer-guides.md)
- [0014: Compose new projects from owned starter files](./0014-starter-files.md)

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

## Maintaining the records

1. Copy the [ADR template](./TEMPLATE.md) to `NNNN-short-name.md` using the next unused number.
2. Fill in the record and add a link above with the same number and title. Merging the change
   accepts the record.
3. Edit details in place when they change. If the choice reverses, write a new record that stands on
   its own. Move the old entry to Retired and remove its file. Record the last commit that still
   contains it. To read a retired ADR, run `git show <commit>:docs/adr/<file>`.

## Retired

| ADR  | Title                                               | Replaced by                                                        | Last commit |
| ---- | --------------------------------------------------- | ------------------------------------------------------------------ | ----------- |
| 0001 | Documentation scope                                 | [Shared ADR 0013](../stomme/shared/adr/0013-document-decisions.md) | `a9ab5247`  |
| 0004 | A Rust coding guide adapts Tau's coding rules       | None                                                               | `e327995`   |
| 0006 | Check the shared Rust lint policy as a floor        | None                                                               | `e327995`   |
| 0015 | Generate Herdr declarations from a pinned herdr-app | None                                                               | `2ce19236`  |
