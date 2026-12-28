# stomme

A shared foundation for project structure, coding rules, and documentation. Read
[the development guide](docs/development.md) for local setup and verification.

- In a fresh shell where mise is not activated, use the
  [tool-pin check and full check command](docs/development.md#check-your-work) instead of plain
  `pnpm run check`.
- Before finishing a document, check its local links and verify every command against the
  repository.

## Architecture

- stomme owns shared rules and checks. Projects own their modules, nouns, and project decisions.
  See [ADR 0002](docs/adr/0002-purpose-and-design.md).
- `packages/cli` is the TypeScript `stomme` CLI, published as `@sqve/stomme`.
- `packages/tasks` holds the repository tasks, run with `pnpm task <task>`. It is private and
  never published. Its release tasks pack and test the packages before a release publishes them.
- `packages/style` is the TypeScript style package, published as `@sqve/stomme-style`. It holds
  the `stomme-imports` plugin, which reads the module table in `stomme.toml`.
- `packages/ui-library` is the UI library package, published as `@sqve/stomme-ui-library`. It
  shows a project's components in all their states and checks them in a browser.
- `foundation/` holds the shared guides, ADRs, rule catalog, and starter files.
- stomme is MIT.

<!-- stomme:start -->
## Shared rules

- Run the full check before finishing changes: `pnpm run check`.
- Format with the `format` script in `package.json`.
- Follow and record project decisions in [docs/adr](docs/adr/README.md). Edit an ADR in place when its details change.
- Follow the shared ADRs in [docs/stomme/shared/adr](docs/stomme/shared/adr/README.md).
- Comment only what the code cannot say. Never describe history.
- Document decisions, not features. See [ADR 0013](docs/stomme/shared/adr/0013-document-decisions.md).
- Read [the general guide](docs/stomme/shared/coding.md).
- Read [the TypeScript guide](docs/stomme/languages/typescript/guide.md).
- Read [the structure guide](docs/stomme/shared/structure.md) when you add, move, or name code, add an import between modules, or edit the module table.
- Read [the documentation guide](docs/stomme/shared/documentation.md) when you add or change a document or an ADR.
- Read [the testing guide](docs/stomme/shared/testing.md) when you add, move, rename, or edit a test, fake, or fixture.
- Read [the stylesheet guide](docs/stomme/shared/stylesheet.md) when you add or edit CSS.
- Read [the ratchet guide](docs/stomme/shared/ratchet.md) for weakened tests and recorded violations.
- Read [the compatibility guide](docs/stomme/shared/compatibility.md) when a program saves a file and reads it back.
- Read [the verification guide](docs/stomme/shared/verification.md) when you add or change a journey or a law, or choose how to check a change.
- Never add, change or remove a law in `verification/laws/` or `tests/laws/` without the owner's approval.
- Read [the Effect guide](docs/stomme/layers/effect/guide.md).
<!-- stomme:end -->
