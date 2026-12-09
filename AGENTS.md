# stomme

A shared foundation for project structure, coding rules, and documentation. Read
[the development guide](docs/development.md) for local setup and verification.

- Read [the ADR guide](docs/adr/README.md) before adding or changing an ADR.
- In a fresh shell, use the [full check command](docs/development.md#check-your-work).
- Before finishing a document, check its local links and verify the commands it gives against the
  repository.

## Architecture

- stomme owns shared rules and checks. Projects own their modules, nouns, and project decisions.
  See [ADR 0002](docs/adr/0002-purpose-and-design.md).
- `packages/cli` is the TypeScript `stomme` CLI, published as `@sqve/stomme`.
- `packages/tasks` holds the repository tasks, run with `pnpm task <task>`. It is private and
  never published. Its release tasks pack and test the packages before a release publishes them.
- `packages/style` is the TypeScript style package, published as `@sqve/stomme-style`. It holds
  the `stomme-imports` plugin, which reads the module table in `stomme.toml`.
- `foundation/` holds the shared guides, ADRs, rule catalog, and starter files.
- stomme is MIT.

<!-- stomme:start -->
# Shared rules

- Run the full check before finishing changes: `pnpm run check`.
- Format with the `format` script in `package.json`.
- Follow the decisions in [docs/adr](docs/adr/README.md).
- Follow the shared ADRs in [docs/stomme/shared/adr](docs/stomme/shared/adr/README.md).
- Record new decisions in [docs/adr](docs/adr/README.md).
- Edit an ADR in place when its details change.
- Comment only what the code cannot say. Never describe history.
- Document decisions, not features. See [ADR 0001](docs/stomme/shared/adr/0001-documentation-scope.md).
- Read [the general guide](docs/stomme/shared/coding.md).
- Read [the TypeScript guide](docs/stomme/languages/typescript/guide.md).
- Read [the effect guide](docs/stomme/layers/effect/guide.md).
<!-- stomme:end -->
