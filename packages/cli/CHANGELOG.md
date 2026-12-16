# @sqve/stomme

## 0.9.0

### Minor Changes

- [#199](https://github.com/sQVe/stomme/pull/199)
  [`6fbc7b8`](https://github.com/sQVe/stomme/commit/6fbc7b8af7b010342f84f78883ab959155509bf1) Thanks
  [@sQVe](https://github.com/sQVe)! - Add optional fallback provider support (defaulting to
  Anthropic `claude-sonnet-5-5` via `fallback-model-token: ${{ secrets.ANTHROPIC_API_KEY }}`) and
  `llm-auth-header` to the reusable OCR review workflow. When the primary provider fails with a
  provider error or its secret is unset, OCR automatically switches to the fallback provider.

- [#197](https://github.com/sQVe/stomme/pull/197)
  [`53260c3`](https://github.com/sQVe/stomme/commit/53260c38c6dd3b9b52c3fe25d3cbe1c0d40d3a3e) Thanks
  [@sQVe](https://github.com/sQVe)! - Switch the default OCR review provider from Morph to OpenAI
  (`gpt-6.2-sol` over `openai-responses`, with `OPENAI_API_KEY` as `model-token`) and allow callers
  to override `llm-url`, `llm-model`, `llm-protocol`, and `llm-extra-body`. Update existing
  `.github/workflows/ocr.yml` callers from `MORPH_API_KEY` to `OPENAI_API_KEY`.

## 0.8.0

### Minor Changes

- [#195](https://github.com/sQVe/stomme/pull/195)
  [commit](https://github.com/sQVe/stomme/commit/3ba60f2eb733801b8eaddcbb6f603ab1ca06bed5) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme check` now enforces `module-table-order`. Consumers
  may need to sort module rows and their `imports` and `public` lists in `stomme.toml` when they
  upgrade. The audits found order violations in fyr (G2) and secondbench (G11).

  The CLI and the imports plugin share a module table reader that preserves numeric row names.

- [#196](https://github.com/sQVe/stomme/pull/196)
  [`515162f`](https://github.com/sQVe/stomme/commit/515162fb7f5a76800d57edb5449e72baa38e3562) Thanks
  [@sQVe](https://github.com/sQVe)! - Pin `@sqve/mutation` to 0.3.0. Regenerate reports in version 2
  and set the report action's `command` to `npx --yes @sqve/mutation@0.3.0`.

  Survivors exit 0 in changed mode. Update CI that expects exit 2 and remove `|| true` to surface
  errors. Ignore `.stryker/` and review the
  [new Stryker defaults](https://github.com/sQVe/mutation/blob/v0.3.0/CHANGELOG.md#030).

### Patch Changes

- [#194](https://github.com/sQVe/stomme/pull/194)
  [`9bd3b91`](https://github.com/sQVe/stomme/commit/9bd3b91623d9a4399f432a505a70d33748c6b9e4) Thanks
  [@sQVe](https://github.com/sQVe)! - Allow PascalCase `.ts` component files under `effect-ui`,
  include all layers in `stomme init` usage, replace `not ported` rule text, polish the managed
  `AGENTS.md` block, and tighten shared guides and ADRs.

- [#192](https://github.com/sQVe/stomme/pull/192)
  [`9570e26`](https://github.com/sQVe/stomme/commit/9570e2679a62af632133ab831c72d0d90014252a) Thanks
  [@sQVe](https://github.com/sQVe)! - Clarify the Effect rules for adapter layers, binary frame
  decoding, browser entry points, piped generators, scoped test layers, and test setup.

## 0.7.1

### Patch Changes

- [#191](https://github.com/sQVe/stomme/pull/191)
  [`a9ab524`](https://github.com/sQVe/stomme/commit/a9ab5247ce68645846e3b99766ded075daa1419f) Thanks
  [@sQVe](https://github.com/sQVe)! - Clarify identifier types, cancellation, environment effects,
  and published package usage. Pass environment values into style configuration and let the style
  runner cancel child processes.

- [#188](https://github.com/sQVe/stomme/pull/188)
  [`a98cd10`](https://github.com/sQVe/stomme/commit/a98cd1049b18eab9f164fb999bd61b1a3e24332a) Thanks
  [@sQVe](https://github.com/sQVe)! - Align the shared guides and rule table with the CLI, including
  document exceptions, module ownership, test placement, and fixture handling.

## 0.7.0

### Minor Changes

- [#185](https://github.com/sQVe/stomme/pull/185)
  [`2b9489c`](https://github.com/sQVe/stomme/commit/2b9489ce0f74563e69daa2ea4b38e3c519047748) Thanks
  [@sQVe](https://github.com/sQVe)! - The reusable sync workflow takes an optional `after-sync`
  input: a shell command it runs after `stomme sync` and commits the files it writes with the sync.
  A project that renders files from the synced guides can refresh them on the Renovate branch, so CI
  does not fail there.

- [#181](https://github.com/sQVe/stomme/pull/181)
  [`b0adee9`](https://github.com/sQVe/stomme/commit/b0adee9d38f76e9632ead486bbd3d0da3dfaacda) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme check` now enforces `weakened-test` again. A change
  may not add a test skip or a lint or type-check suppression, or delete a test case, against the
  target branch. To delete a test case with the behavior it covered, label the pull request
  `stomme:deleted-tests`. The check reads the label from `GITHUB_EVENT_PATH`, so a project's CI must
  list the `labeled` and `unlabeled` pull request types. The TypeScript starter's `ci.yml` now does.

  `weakened-test` and `violation-growth` compare with the merge base of `HEAD` and the target
  branch. A branch behind the target, or a release tag checked after `main` moved on, no longer
  reports the target's newer tests or entries.

### Patch Changes

- [#187](https://github.com/sQVe/stomme/pull/187)
  [`8e061f4`](https://github.com/sQVe/stomme/commit/8e061f48a5539a79e035f26bcaf3d032f22e8ad0) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme-imports/module-boundaries` checks configured modules
  outside `src/` and relative imports between modules in different workspace packages.

## 0.6.0

### Minor Changes

- [#179](https://github.com/sQVe/stomme/pull/179)
  [`71c6f57`](https://github.com/sQVe/stomme/commit/71c6f5797aadb49e24f8d1a0a5ed65c1a591628f) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme check` now enforces `typescript-file-case` and
  `typescript-catch-all-name` again. A TypeScript file name must be camelCase, or PascalCase when
  the file exports a class of that name. A test of such a class file, or of a `.tsx` component, may
  be PascalCase too. With the `react` layer selected, `.tsx` files are left to that layer. A
  TypeScript file or a folder that holds TypeScript files must not be named `shared`, `utils`,
  `helpers`, `common` or `types`. The check no longer reads `skeleton`, `vendor` or `target`
  folders.

- [#183](https://github.com/sQVe/stomme/pull/183)
  [`183e8f0`](https://github.com/sQVe/stomme/commit/183e8f04831b13850b8c9212cd721c99196621c0) Thanks
  [@sQVe](https://github.com/sQVe)! - `adr-file-name` now requires a kebab-case slug, as the shared
  file-name ADR states. A file such as `0024-New_Decision.md` fails the check.

- [#179](https://github.com/sQVe/stomme/pull/179)
  [`71c6f57`](https://github.com/sQVe/stomme/commit/71c6f5797aadb49e24f8d1a0a5ed65c1a591628f) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme check` now enforces `layer-declared` again. A project
  must list the layer of each framework it uses: `effect` or `react` for a dependency in the root
  `package.json`, `pi` for a `pi` field in it, and `herdr` for a `mod.json` beside a `main.ts`.

- [#183](https://github.com/sQVe/stomme/pull/183)
  [`183e8f0`](https://github.com/sQVe/stomme/commit/183e8f04831b13850b8c9212cd721c99196621c0) Thanks
  [@sQVe](https://github.com/sQVe)! - `adr-index-entry` now reports a list item in the ADR index's
  Index section that holds text but no link, such as `- 0024: New decision`. A list item with nested
  items may still name a topic.

- [#179](https://github.com/sQVe/stomme/pull/179)
  [`71c6f57`](https://github.com/sQVe/stomme/commit/71c6f5797aadb49e24f8d1a0a5ed65c1a591628f) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme check` now enforces `violation-stale` and
  `violation-growth` again. An entry in `[[violations]]` that matches no problem fails the check.
  When the list has entries, the check reads `stomme.toml` from the target branch and fails each
  entry that the target does not record. The new `check --base <ref>` names the target. Without it,
  the check uses `refs/remotes/origin/$GITHUB_BASE_REF`, or `refs/remotes/origin/main`. CI must
  fetch the target branch.

### Patch Changes

- [#180](https://github.com/sQVe/stomme/pull/180)
  [`b622175`](https://github.com/sQVe/stomme/commit/b62217552e29d97716aeb929b0230527c5b44510) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme check` now allows projects with `"private": true` in
  their root `package.json` to omit `LICENSE`.

- [#183](https://github.com/sQVe/stomme/pull/183)
  [`183e8f0`](https://github.com/sQVe/stomme/commit/183e8f04831b13850b8c9212cd721c99196621c0) Thanks
  [@sQVe](https://github.com/sQVe)! - `adr-retired-number` reads the four-digit number in a Retired
  table cell, so a cell written as `ADR 0011` still blocks a new ADR from reusing `0011`.

## 0.5.1

### Patch Changes

- [#177](https://github.com/sQVe/stomme/pull/177)
  [`38882f8`](https://github.com/sQVe/stomme/commit/38882f894646623ccf66167135c1fe04cc3e966f) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme init` starts a TypeScript project on `vite-plus` 1.8.0
  and `vitest` 5.1.1.

## 0.5.0

### Minor Changes

- [#175](https://github.com/sQVe/stomme/pull/175)
  [`69ec64c`](https://github.com/sQVe/stomme/commit/69ec64c6976a9b49d8c36d29009aa4e3edb3fd4e) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme check` now checks file names. `folder-noun-repeat`
  fails a file that repeats its folder's name, such as `horse/horseSaddle.ts`.
  `entry-outside-folder` fails `x.ts` beside a folder `x/` that holds production files and no entry
  file, such as `x/x.ts` or `x/x.js`. `no-index-file` and `test-file-name` are now enforced. Each
  problem's key is the file name, so a project can record a hit in `[[violations]]` until it renames
  the file.

  The new `stomme signals [--json]` command lists four or more files in one folder that share a noun
  and have no folder of their own. A signal never fails it. It exits 1 when it cannot read the
  project or gets an unknown argument.

### Patch Changes

- [#173](https://github.com/sQVe/stomme/pull/173)
  [`fcdc6cc`](https://github.com/sQVe/stomme/commit/fcdc6cc607be91a285517320496fc1b7536585a6) Thanks
  [@sQVe](https://github.com/sQVe)! - Count a unit test beside a single-file module row as part of
  that module, so it may import the module it tests. If several file stems match the test file name,
  use the longest one.

## 0.4.0

### Minor Changes

- [#172](https://github.com/sQVe/stomme/pull/172)
  [`bd2e432`](https://github.com/sQVe/stomme/commit/bd2e432eee47ad6b3f65fd5f9b82c52f1f1764f9) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme init` writes `@sqve/stomme-style` and the
  `stomme-style` scripts, and `stomme sync` pins `@sqve/stomme-style`. `stomme sync` does not swap
  the old package names, so replace them by hand as the `@sqve/stomme-style` changelog describes.

## 0.3.0

### Minor Changes

- [#171](https://github.com/sQVe/stomme/pull/171)
  [`0fbada7`](https://github.com/sQVe/stomme/commit/0fbada74b9fab3d4e285d4f90386b53775727068) Thanks
  [@sQVe](https://github.com/sQVe)! - The `effect` layer now fails the check on Effect suggestions,
  such as `allOfMapToForEach` and `schemaClassMissingBrand`. Its starter `tsconfig.json` sets
  `ignoreEffectSuggestionsInTscExitCode` to `false`, and the `effect-diagnostics` rule asks for the
  same.

- [#165](https://github.com/sQVe/stomme/pull/165)
  [`01b2d5e`](https://github.com/sQVe/stomme/commit/01b2d5e2b92f76cbd3f1accd56a1745ceafaa95d) Thanks
  [@sQVe](https://github.com/sQVe)! - Release stomme as a TypeScript CLI on npm. Add `@sqve/stomme`
  as an exact development dependency and run `stomme check`. The mise pin is gone. `stomme.toml` no
  longer takes `language` or `version`, and it names the project's full check in `full_check`. The
  imports plugin reads the new `stomme.toml`.

  To move a project to 0.3:

  1. Remove the stomme mise pin, and `language` and `version` from `stomme.toml`. Add `full_check`
     to `stomme.toml`: the argument list of the project's full check, such as
     `["pnpm", "run", "check"]`.
  2. Add `@sqve/stomme` as an exact development dependency and replace `mise exec -- stomme check`
     with `stomme check`.
  3. Pin the `sync-update.yml` and `ocr-review.yml` calls to the 0.3.0 release commit with a
     `# v0.3.0` comment.
  4. Delete `docs/stomme/`, run `stomme sync` through the package manager, such as
     `pnpm exec stomme sync`, then install again, because `sync` moves the pins of the other stomme
     packages.
