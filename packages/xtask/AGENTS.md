# stomme repository tasks

Tasks that maintain this repository, named `@sqve/stomme-xtask`. The package is private and never
published. Run a task from the repository root with `pnpm xtask <task>`.

- Run `pnpm --filter @sqve/stomme-xtask run check` before finishing changes. It runs typechecking,
  the style check through `stomme-ts-style`, the format check, and all tests.
- Fix style with `pnpm --filter @sqve/stomme-xtask style:fix`; it lints with the house rules, then
  formats.
- Follow [the Effect guide](../../foundation/layers/effect/guide.md) and
  [ADR 0018](../../docs/adr/0018-effect-in-stomme-code.md) for Effect, and the code and test rules
  in [the CLI guide](../cli/AGENTS.md). A task imports CLI code from `../cli/src` by its relative
  path, and its tests use the helpers in `../cli/tests`.
- `src/task.ts` routes a task name to its code. `src/main.ts` is the entry point.
- `src/release/` holds the release tasks. They run tools such as pnpm and the packed CLI as child
  processes. Test them with a fake tool from `tests/fakeTool.ts`, never with the registry.
