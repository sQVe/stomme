# stomme CLI

The TypeScript CLI, published as `@sqve/stomme`. Only the release workflow publishes it. See
[ADR 0020](../../docs/adr/0020-npm-distribution.md).

- Run `pnpm --filter @sqve/stomme run check` before finishing changes. It runs typechecking, the
  style check through `stomme-ts-style`, the format check, the build, and all tests.
- Fix style with `pnpm --filter @sqve/stomme style:fix`; it lints with the house rules, then
  formats.
- Follow [the Effect guide](../../foundation/layers/effect/guide.md) for errors, services, and
  tests, and [ADR 0018](../../docs/adr/0018-effect-in-stomme-code.md) for stomme's own Effect
  choices. Follow the other decisions in [docs/adr](../../docs/adr/README.md), and record new
  decisions there.
- `src/rule.ts` is the rule registry. It lists every shared rule with its owner, its checker, and
  its status. After you change it, run `pnpm xtask rules` to write the rules table.
- A rule that this package enforces has a `pass` and a `fail` project in
  `tests/fixtures/rules/<rule>/`. `tests/ruleFixtures.test.ts` runs every pair through
  `checkProject` in `src/checkProject.ts`, which runs every check.
- The fixture tests check against the release in `tests/fixtureRelease.ts`, not the package's own.
  Its guides are in `tests/fixtures/foundation/`. The `synced-files` and `agents-block` fixtures
  hold what `syncProject` writes for that release, so write them again with `syncProject` after you
  change the managed block, the record format, or the fixture foundation.
- The build copies `foundation/` and `packages.toml` into `dist/`. Built code reads that copy, and
  source code reads the repository's. Read them only through `readRelease` in
  `src/sync/foundation.ts`.
- `src/main.ts` is the entry point. Only it runs an Effect, provides the Node layers, and writes to
  the terminal.
- Name values in camelCase and types in PascalCase. Never SCREAMING_CASE, not even for module
  constants.
- Comment only what the code cannot say, such as a constraint or a workaround. Do not cite tickets,
  ADRs, or reviews, and do not describe the code's history.

## Tests

- Assert the rule and the path of a problem, never its message text.
- Test a rule's decisions on the pure function that makes them. Test file access through the
  function that returns the Effect.
- Run an Effect that reads files with `it.effect` from `@effect/vitest`, and provide
  `NodeServices.layer` in the test. Build its files in a temporary directory with `writeProject`, or
  read a checked-in fixture folder in place without writing to it.
