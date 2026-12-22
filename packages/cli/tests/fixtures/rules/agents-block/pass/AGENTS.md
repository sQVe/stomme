# Project

Own text.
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
<!-- stomme:end -->
