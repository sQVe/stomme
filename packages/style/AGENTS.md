# stomme-style

Zero-config Oxlint house style for TypeScript projects, published as `@sqve/stomme-style`. Read the
[README](README.md) for usage.

- Run `pnpm --filter @sqve/stomme-style run check` before finishing changes. It runs typechecking,
  the self-lint through `stomme-style`, the format check, the build, and all tests on Node and Bun.
- Fix style with `pnpm --filter @sqve/stomme-style run style:fix`; it lints with the house rules,
  then formats.
- A change to `src/` needs a changeset. Create it with `pnpm changeset` from the repository root.
- The CLI builds `src/moduleTable.ts` and `src/stommeToml.ts` through source links. A change to
  either file needs a changeset for both packages.
- Do not write documents that explain how a rule works.
- Every rule in the package is on for every consumer. Do not add a rule that a consumer would need
  to turn off, and do not add options for turning rules off. Area-specific rules go in a preset.
- Put each plugin rule in its own file under `src/rules/`, with its `RuleTester` test beside it.
  Shared syntax helpers go in `src/syntax/`. The `stomme-imports` plugin and its rules live in
  `src/imports/`, and its packed package tests in `tests/imports/`.
- Pin `vite-plus`, `@stylistic/eslint-plugin`, `@oxlint/plugins`, `oxlint`, and `vitest` to exact
  versions, and upgrade them together. `tests/pins.test.ts` fails when a pin differs from the
  version Vite Plus declares.

## Tests

- Test behavior a caller can observe: a rule's diagnostics and fixes, or the command's exit status
  and output.
- Rule tests run in process with `RuleTester`. Behavior that depends on loading the package, such as
  plugin paths, the style switch, presets, and the runner, goes in `tests/packageSuite.ts`, which
  runs the packed package. Node runs every test. Bun runs only `loadingTests`, the tests that load
  the config, plugin, and presets. The tests run concurrently, so give each test its own fixture
  folder.
- Use temporary directories for fixtures and remove them when the test finishes.
- Never drop assertions or failure cases to save time.
