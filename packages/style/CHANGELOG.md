# @sqve/stomme-style

## 6.0.0

### Major Changes

- [#244](https://github.com/sQVe/stomme/pull/244)
  [`b0f4d69`](https://github.com/sQVe/stomme/commit/b0f4d699343b59383127bd88f228ee15ce5f5414) Thanks
  [@sQVe](https://github.com/sQVe)! - Upgrade `vite-plus` from 1.8.0 to 1.12.0, and the tools pinned
  with it: `oxlint` and `@oxlint/plugins` to 1.99.0, and `vitest` to 5.1.2. `vite-plus` is a peer
  dependency, so consumers must upgrade to 1.12.0 as well. This fixes five high severity advisories
  in `vite-plus`.

  Upgrade `@stylistic/eslint-plugin` from 5.10.0 to 6.1.1. It no longer needs ESLint, so consumers
  stop installing ESLint and its vulnerable `cross-spawn` and `minimatch` versions through this
  package.

## 5.1.2

### Patch Changes

- [#242](https://github.com/sQVe/stomme/pull/242)
  [`69ebd13`](https://github.com/sQVe/stomme/commit/69ebd139a5e34063a820876b2e15f6b550d29202) Thanks
  [@sQVe](https://github.com/sQVe)! - Allow plain numbers in the `*.cases.ts` files of a UI library,
  such as the `widths` of an example.

## 5.1.1

### Patch Changes

- [#230](https://github.com/sQVe/stomme/pull/230)
  [`acf228e`](https://github.com/sQVe/stomme/commit/acf228e2fce3822bebb59f316f4169ead3884dd3) Thanks
  [@sQVe](https://github.com/sQVe)! - Accept a PascalCase name for a component that `.make(…)`
  finishes from a definition in another file.

## 5.1.0

### Minor Changes

- [#220](https://github.com/sQVe/stomme/pull/220)
  [`6727443`](https://github.com/sQVe/stomme/commit/6727443666192e6cd5b9c44f049dc80bbd23ef8e) Thanks
  [@sQVe](https://github.com/sQVe)! - Projects that write their own CSS can opt in to shared
  Stylelint rules. Extend `@sqve/stomme-style/stylelint` in `stylelint.config.ts`, install
  `stylelint` and `stylelint-config-standard`, and pass `--css` to `stomme-style`. The style check
  then covers CSS, and `--fix` fixes what Stylelint can fix. Projects that do not pass `--css` need
  no change.

  `stomme sync` adds a stylesheet guide, which agents read when they add or edit CSS.

## 5.0.4

### Patch Changes

- [#206](https://github.com/sQVe/stomme/pull/206)
  [`25bc0b9`](https://github.com/sQVe/stomme/commit/25bc0b9d167d97fa1725f7bddc0ecb9d5e71a0f8) Thanks
  [@sQVe](https://github.com/sQVe)! - Stop exporting the internal `isOwnValueBinding` helper in
  `@sqve/stomme-style` after enabling Knip dead-code checks across the workspace.

- [#207](https://github.com/sQVe/stomme/pull/207)
  [`de147bc`](https://github.com/sQVe/stomme/commit/de147bcb94ced8fb611fe73579036813c072613c) Thanks
  [@sQVe](https://github.com/sQVe)! - Report focused and skipped Effect tests inside `layer()`
  blocks from `@effect/vitest`. Also report a `layer()` block that is not called at once with an
  inline callback whose parameter is named `it`, a copy of `layer`, a use of that `it`, or of a
  tester it returns such as `it.runIf(condition)`, through a copy or a helper, and a member of that
  `it` chosen by a variable.

## 5.0.3

### Patch Changes

- [#195](https://github.com/sQVe/stomme/pull/195)
  [commit](https://github.com/sQVe/stomme/commit/3ba60f2eb733801b8eaddcbb6f603ab1ca06bed5) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme check` now enforces `module-table-order`. Consumers
  may need to sort module rows and their `imports` and `public` lists in `stomme.toml` when they
  upgrade. The audits found order violations in fyr (G2) and secondbench (G11).

  The CLI and the imports plugin share a module table reader that preserves numeric row names.

## 5.0.2

### Patch Changes

- [#191](https://github.com/sQVe/stomme/pull/191)
  [`a9ab524`](https://github.com/sQVe/stomme/commit/a9ab5247ce68645846e3b99766ded075daa1419f) Thanks
  [@sQVe](https://github.com/sQVe)! - Clarify identifier types, cancellation, environment effects,
  and published package usage. Pass environment values into style configuration and let the style
  runner cancel child processes.

## 5.0.1

### Patch Changes

- [#187](https://github.com/sQVe/stomme/pull/187)
  [`8e061f4`](https://github.com/sQVe/stomme/commit/8e061f48a5539a79e035f26bcaf3d032f22e8ad0) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme-imports/module-boundaries` checks configured modules
  outside `src/` and relative imports between modules in different workspace packages.

## 5.0.0

### Major Changes

- [#177](https://github.com/sQVe/stomme/pull/177)
  [`38882f8`](https://github.com/sQVe/stomme/commit/38882f894646623ccf66167135c1fe04cc3e966f) Thanks
  [@sQVe](https://github.com/sQVe)! - Upgrade `vite-plus` from 1.6.0 to 1.8.0, and the tools pinned
  with it: `oxlint` and `@oxlint/plugins` to 1.94.0, and `vitest` to 5.1.1. `vite-plus` is a peer
  dependency, so consumers must upgrade to 1.8.0 as well. `vp lint` 1.8.0 runs type-aware lint with
  its own `tsrs` checker, so the package no longer pins `oxlint-tsgolint`. A consumer that lints
  only through `vp lint` can remove it.

## 4.0.1

### Patch Changes

- [#173](https://github.com/sQVe/stomme/pull/173)
  [`fcdc6cc`](https://github.com/sQVe/stomme/commit/fcdc6cc607be91a285517320496fc1b7536585a6) Thanks
  [@sQVe](https://github.com/sQVe)! - Count a unit test beside a single-file module row as part of
  that module, so it may import the module it tests. If several file stems match the test file name,
  use the longest one.

## 4.0.0

### Major Changes

- [#172](https://github.com/sQVe/stomme/pull/172)
  [`bd2e432`](https://github.com/sQVe/stomme/commit/bd2e432eee47ad6b3f65fd5f9b82c52f1f1764f9) Thanks
  [@sQVe](https://github.com/sQVe)! - Rename `@sqve/stomme-ts-style` to `@sqve/stomme-style`, with
  the command `stomme-style`. The package now holds the `stomme-imports` plugin, so
  `@sqve/stomme-ts-imports` is gone. The plugin and rule names stay the same, and the `lint` config
  still loads the import rules in every project. The old names get no new versions.

  To move a project:

  1. Replace the `@sqve/stomme-ts-style` dependency with `@sqve/stomme-style` at the version stomme
     pins, and remove any `@sqve/stomme-ts-imports` dependency.
  2. Change the imports from `@sqve/stomme-ts-style` and `@sqve/stomme-ts-style/plugin` to
     `@sqve/stomme-style` and `@sqve/stomme-style/plugin`.
  3. Change `stomme-ts-style` to `stomme-style` in scripts, such as `style:check` and `style:fix`,
     and in staged hooks.
  4. Replace both old names with `@sqve/stomme-style` in `minimumReleaseAgeExclude` and any other
     package lists, then install again.

## 3.0.0

### Major Changes

- [#162](https://github.com/sQVe/stomme/pull/162)
  [`eb9aa6f`](https://github.com/sQVe/stomme/commit/eb9aa6f660751c852b2e3412639327f71f4d2de8) Thanks
  [@sQVe](https://github.com/sQVe)! - The style package now loads `@sqve/stomme-ts-imports` and
  turns on `stomme-imports/module-boundaries` and `stomme-imports/role-imports` in every project,
  with or without `STOMME_STYLE`. A project whose `stomme.toml` has module rows or roles now fails
  lint on an import that breaks them.

  Module rows use `path` instead of `entry`. A row claims a file or a whole folder, and
  `open = true` makes every file of a folder module public. Imports between `[roles]` paths follow
  the shared role directions. Without a `stomme.toml`, the plugin reports nothing. Rewrite each row:
  `entry = "src/config/config.ts"` becomes `path = "src/config"`, and `entry = "src/errors.ts"`
  becomes `path = "src/errors.ts"`.

### Minor Changes

- [#156](https://github.com/sQVe/stomme/pull/156)
  [`7cf2f61`](https://github.com/sQVe/stomme/commit/7cf2f619abd09ad364c928098710fa35d4f8be36) Thanks
  [@sQVe](https://github.com/sQVe)! - Add the `effectUi` preset. It lets a `const` made by a call on
  an `effect` or `effect/*` import, or by `.pipe` on a PascalCase value, use a PascalCase name, as
  Effect UI components, mounts, and schemas do. The `naming-convention` rule takes the modules as
  its `pascalCaseCallModules` option and the methods, such as `pipe`, as its `pascalCaseMethods`
  option. The preset also lets a call chain that starts at the view builder `h`, or whose first call
  takes an `h` element directly or as an option, stay inline as an argument, through the new
  `chainRoots` option of `no-unnamed-arguments`.

- [#167](https://github.com/sQVe/stomme/pull/167)
  [`f20f46d`](https://github.com/sQVe/stomme/commit/f20f46d3e696f0d69b8998fed56a3c793d6c3e0e) Thanks
  [@sQVe](https://github.com/sQVe)! - Support `@effect/vitest` in the `vitest` preset.
  `vitest/no-standalone-expect` now treats `it.effect` and `it.live`, with their `each`, `fails`,
  `prop`, `runIf`, and `skipIf` forms, as test blocks. The new
  `stomme-tests/no-focused-or-skipped-effect-tests` rule bans `.only` and `.skip` on `it.effect` and
  `it.live`, which the Vitest rules do not see. It loads without the house rules.

### Patch Changes

- [#171](https://github.com/sQVe/stomme/pull/171)
  [`0fbada7`](https://github.com/sQVe/stomme/commit/0fbada74b9fab3d4e285d4f90386b53775727068) Thanks
  [@sQVe](https://github.com/sQVe)! - Turn off `unicorn/no-array-method-this-argument`. It reported
  the callback of `Effect.forEach(items, run)` as a `thisArg`. Delete any disable directive for the
  rule, because the house style reports an unused directive as an error.

- [#167](https://github.com/sQVe/stomme/pull/167)
  [`f20f46d`](https://github.com/sQVe/stomme/commit/f20f46d3e696f0d69b8998fed56a3c793d6c3e0e) Thanks
  [@sQVe](https://github.com/sQVe)! - Turn off `unicorn/throw-new-error`. It reported every call of
  a function named like an error, such as Effect's `Schema.TaggedError<Self>()` factory in a class's
  `extends` clause. `unicorn/new-for-builtins` still requires `new Error()`.
- Updated dependencies
  [[`eb9aa6f`](https://github.com/sQVe/stomme/commit/eb9aa6f660751c852b2e3412639327f71f4d2de8),
  [`01b2d5e`](https://github.com/sQVe/stomme/commit/01b2d5e2b92f76cbd3f1accd56a1745ceafaa95d)]:
  - @sqve/stomme-ts-imports@0.3.0

## 2.0.0

### Major Changes

- [#137](https://github.com/sQVe/stomme/pull/137)
  [`5de1a9a`](https://github.com/sQVe/stomme/commit/5de1a9a86d75ee153c397e9edf6850bbe75ffbdb) Thanks
  [@sQVe](https://github.com/sQVe)! - Rename the house rule plugin from `seam` to `stomme-style`, so
  its rules are now `stomme-style/<rule>`, and rename the style switch from `SEAM_STYLE` to
  `STOMME_STYLE`. Update disable comments and config that name `seam/<rule>`.

## 1.0.0

### Major Changes

- [#72](https://github.com/sQVe/stomme/pull/72)
  [`e7e219b`](https://github.com/sQVe/stomme/commit/e7e219b610207bf95bf73b717515f785f9b1aa35) Thanks
  [@sQVe](https://github.com/sQVe)! - Upgrade `vite-plus` from 0.3.0 to 1.6.0, and the tools pinned
  with it: `oxlint` and `@oxlint/plugins` to 1.93.0, `oxlint-tsgolint` to 7.0.2006, and `vitest` to
  5.1.0. `vite-plus` is a peer dependency, so consumers must upgrade to 1.6.0 as well.

### Minor Changes

- [#68](https://github.com/sQVe/stomme/pull/68)
  [`b32937c`](https://github.com/sQVe/stomme/commit/b32937c092f6c4cc9f5d79fb192ebda71c23a7b4) Thanks
  [@sQVe](https://github.com/sQVe)! - Pin `vitest/no-focused-tests` and `vitest/no-disabled-tests`
  in the Vitest preset, so the bans stay on if oxlint moves either rule out of the default
  `correctness` category.

## 0.4.0

### Minor Changes

- [#20](https://github.com/sQVe/stomme/pull/20)
  [`fcfa0f4`](https://github.com/sQVe/stomme/commit/fcfa0f472af39398e0076fc11405e3c630f95dae) Thanks
  [@sQVe](https://github.com/sQVe)! - Turn off `react/react-in-jsx-scope` in the React preset,
  because the automatic JSX runtime puts no `React` in scope.

## 0.3.0

### Minor Changes

- [#9](https://github.com/sQVe/stomme/pull/9)
  [`be7ed11`](https://github.com/sQVe/stomme/commit/be7ed11935813c2482c9809e27c14afe75984d97) Thanks
  [@sQVe](https://github.com/sQVe)! - Add `seam/no-unnamed-arguments`, which rejects a ternary or
  call chain passed as a call argument. It also checks values nested in logical, binary, unary, and
  template expressions, and in computed object and member keys.

### Patch Changes

- [#5](https://github.com/sQVe/stomme/pull/5)
  [`4f9556d`](https://github.com/sQVe/stomme/commit/4f9556d53890f03b127cb3f6aeda41ddc7854b90) Thanks
  [@sQVe](https://github.com/sQVe)! - Treat `--fix` after a path as a path, so
  `stomme-ts-style <file> --fix` no longer fixes the file.

## 0.2.0

### Minor Changes

- [#5](https://github.com/sQVe/seam/pull/5)
  [`649e212`](https://github.com/sQVe/seam/commit/649e2124846ed9d20eb1bdb57b8a3fc41db8c66b) Thanks
  [@sQVe](https://github.com/sQVe)! - A type assertion no longer needs a `SAFETY:` comment when a
  one-line disable comment for `typescript/no-unsafe-type-assertion` gives a reason.
