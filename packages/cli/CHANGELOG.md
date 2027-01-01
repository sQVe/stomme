# @sqve/stomme

## 0.14.1

### Patch Changes

- [#244](https://github.com/sQVe/stomme/pull/244)
  [`b0f4d69`](https://github.com/sQVe/stomme/commit/b0f4d699343b59383127bd88f228ee15ce5f5414) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme init` starts a TypeScript project on `vite-plus`
  1.12.0 and `vitest` 5.1.2. `stomme sync` moves a project's `vite-plus` to 1.12.0, and
  `stomme check` reports any other version.

## 0.14.0

### Minor Changes

- [#238](https://github.com/sQVe/stomme/pull/238)
  [`3040fa5`](https://github.com/sQVe/stomme/commit/3040fa5c14eaa00c85fbf8d32685109ec8670cef) Thanks
  [@sQVe](https://github.com/sQVe)! - Add `@sqve/stomme-ui-library`, a development page that shows
  each UI component in all its states. It checks the examples in a browser, also at the widths they
  must fit, and makes before and after pictures of the ones that changed. The Effect UI guide says
  how to keep examples, and `stomme sync` moves the package with the release.

### Patch Changes

- [#236](https://github.com/sQVe/stomme/pull/236)
  [`121582b`](https://github.com/sQVe/stomme/commit/121582bd8fca80d59334e8d18f525245a8b6f64d) Thanks
  [@sQVe](https://github.com/sQVe)! - New projects start with pnpm 12.30.1, which fixes a critical
  security problem in pnpm 12.0 to 12.9 (GHSA-jg5c-8mvg-5wph). Existing projects keep their pin, so
  change it in `package.json` and `mise.toml` yourself.

- [#242](https://github.com/sQVe/stomme/pull/242)
  [`69ebd13`](https://github.com/sQVe/stomme/commit/69ebd139a5e34063a820876b2e15f6b550d29202) Thanks
  [@sQVe](https://github.com/sQVe)! - Allow plain numbers in the `*.cases.ts` files of a UI library,
  such as the `widths` of an example.

## 0.13.0

### Minor Changes

- [#234](https://github.com/sQVe/stomme/pull/234)
  [`d70a6ea`](https://github.com/sQVe/stomme/commit/d70a6eacbef3b90b90bd62e06022c01484053afc) Thanks
  [@sQVe](https://github.com/sQVe)! - Make Open Code Review runs faster and more focused:

  - Run OCR with `--effort low` in the reusable workflow across initial, resumed, and fallback runs.
  - Omit `merge_system_rule` from generated `docs/stomme/ocr-rules.json` entries so OCR skips its
    built-in language checklist while keeping its core review prompt.
  - Stop adding test file patterns to `include` in `docs/stomme/ocr-rules.json`, so OCR skips test
    files by default unless a project opts in through `.opencodereview/rule.json`.
  - Strip `<!-- ocr:skip -->` list items and `<!-- ocr:skip:start -->` / `<!-- ocr:skip:end -->`
    blocks from guides when rendering `docs/stomme/ocr-rules/*.md`, and mark linter-enforced, setup,
    and test-only sections in the shared and layer guides.

## 0.12.0

### Minor Changes

- [#231](https://github.com/sQVe/stomme/pull/231)
  [`0fb8f74`](https://github.com/sQVe/stomme/commit/0fb8f747253bc3bf06fc965ed1e2e40d7b1fb4a6) Thanks
  [@sQVe](https://github.com/sQVe)! - Let the reusable OCR review workflow try up to four providers
  in order: OpenAI, Claude, Gemini, then a second Claude account. Add the `GEMINI_API_KEY` and
  `ANTHROPIC_API_KEY_2` secrets and pass them as `second-fallback-model-token` and
  `third-fallback-model-token` to use the last two. The `providers` input replaces the `llm-*` and
  `fallback-llm-*` inputs.

## 0.11.1

### Patch Changes

- [#227](https://github.com/sQVe/stomme/pull/227)
  [`031781a`](https://github.com/sQVe/stomme/commit/031781ad75bf9e62be66ed7ddf02ba0eb9932caa) Thanks
  [@sQVe](https://github.com/sQVe)! - Point the synced rule catalog at the new paths of the checks
  it names.

## 0.11.0

### Minor Changes

- [#223](https://github.com/sQVe/stomme/pull/223)
  [`df370ff`](https://github.com/sQVe/stomme/commit/df370ff97faca6c98e4dd3c3a1665928d0e1fbae) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme check` now fails a change that adds names to a folder
  with more than 20. A file, its tests, and its CSS count as one name, and test folders count too.
  The check compares with the target branch, so folders that are already crowded need no entry in
  `stomme.toml` and pass until they grow. The failure lists files in the folder that share a first
  word.

  The `stomme signals` command is gone. Remove any call to it.

- [#224](https://github.com/sQVe/stomme/pull/224)
  [`0dcfc40`](https://github.com/sQVe/stomme/commit/0dcfc405bc0c1230c1ccdaaefbee12a75ce14dd5) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme check` now fails a change that adds lines to a
  TypeScript file over its limit: 800 lines for production files and 1,000 for tests and other
  files. The check compares with the target branch, so files that are already large pass until they
  grow.

  A project can give a file its own limit in `stomme.toml`, with a `[[large_files]]` entry that
  holds a `path`, a number of `lines`, and a `reason`. A change that removes a listed file, or
  brings it back under the shared limit, must remove the entry too.

- [#220](https://github.com/sQVe/stomme/pull/220)
  [`6727443`](https://github.com/sQVe/stomme/commit/6727443666192e6cd5b9c44f049dc80bbd23ef8e) Thanks
  [@sQVe](https://github.com/sQVe)! - Projects that write their own CSS can opt in to shared
  Stylelint rules. Extend `@sqve/stomme-style/stylelint` in `stylelint.config.ts`, install
  `stylelint` and `stylelint-config-standard`, and pass `--css` to `stomme-style`. The style check
  then covers CSS, and `--fix` fixes what Stylelint can fix. Projects that do not pass `--css` need
  no change.

  `stomme sync` adds a stylesheet guide, which agents read when they add or edit CSS.

### Patch Changes

- [#222](https://github.com/sQVe/stomme/pull/222)
  [`d8f5ea9`](https://github.com/sQVe/stomme/commit/d8f5ea9f0210eaafffd40bd33f08bfed4a1904ff) Thanks
  [@sQVe](https://github.com/sQVe)! - Correct the shared guides and ADRs that `stomme sync` writes.
  When the module-table check reports a use, fix the import or update the table. A law change needs
  the owner's approval, not only a question to the owner. The `law-change` message now says so too.
  ADRs 0022, 0026, and 0044 now match the guides.

- [#218](https://github.com/sQVe/stomme/pull/218)
  [`b2430c0`](https://github.com/sQVe/stomme/commit/b2430c0b836c136aff97115278c73a27d6897fb8) Thanks
  [@sQVe](https://github.com/sQVe)! - Report deleted tests as notices outside pull requests so
  pre-commit hooks can pass. Pull request checks still require the `stomme:deleted-tests` label for
  deletions.

## 0.10.0

### Minor Changes

- [#212](https://github.com/sQVe/stomme/pull/212)
  [`7471b4b`](https://github.com/sQVe/stomme/commit/7471b4bd070469f1967b369db7968a5c9d914761) Thanks
  [@sQVe](https://github.com/sQVe)! - `stomme check` now reports broken links into `docs/stomme/`
  from a project's own Markdown files, under the new `synced-link` rule. Existing projects may fail
  after updating. Point each reported link at an existing file and heading in `docs/stomme/`, or
  remove it.

- [#202](https://github.com/sQVe/stomme/pull/202)
  [`677bdd2`](https://github.com/sQVe/stomme/commit/677bdd2c6c1277bbb30e3cd9baaa3de39c288c6a) Thanks
  [@sQVe](https://github.com/sQVe)! - Close four gaps where `stomme check` passed silently. Existing
  projects may fail after updating:

  - `weakened-test` now detects deleted test cases whose quoted name wraps onto the line after `(`
    (such as formatted `it.effect(\n  '...',\n)` calls). Keep the test case, or label the pull
    request `stomme:deleted-tests` when removing its behavior.
  - `package-pin` now reports `@sqve/stomme` in the root `package.json` when it is declared under
    `dependencies` or when its `devDependencies` version is not the exact running version (such as
    `"^0.9.0"`). Pin `@sqve/stomme` to the exact version under `devDependencies` in `package.json`.
  - `package-pin` now checks `vite-plus` against the release pin (`1.8.0`), `stomme sync` updates a
    declared `vite-plus` to that pin, and the shared Renovate preset disables standalone `vite-plus`
    updates. Run `stomme sync` and reinstall dependencies if `vite-plus` differs.
  - `typescript-file-case` now checks `.tsx` files even when the `react` layer is selected.
    PascalCase component files (and their tests) and camelCase `.tsx` files still pass; rename
    invalid `.tsx` files such as snake_case or kebab-case names to camelCase, or PascalCase for a
    component or class file.

- [#211](https://github.com/sQVe/stomme/pull/211)
  [`effbfbe`](https://github.com/sQVe/stomme/commit/effbfbe677d7e4e355685d1bc035c06ec95cd97d) Thanks
  [@sQVe](https://github.com/sQVe)! - Remove the `herdr` and `pi` layers. `stomme init` and
  `stomme check` now refuse them as unknown layers, and `stomme check` no longer reports a project
  that uses Herdr or Pi without listing the layer. Before you update a project whose `stomme.toml`
  names Herdr or Pi:

  1. Remove `herdr` and `pi` from `layers`.
  2. Remove each `[[violations]]` entry whose `rule` is `layer-declared` and whose `key` is `herdr`
     or `pi`, and each entry whose `rule` starts with `herdr-` or `pi-`.
  3. In a Herdr project, remove the `postinstall`, `build`, `mod:install` and `check:layer:herdr`
     scripts from `package.json`, and the `http:herdr-app` tool from `mise.toml`, unless the project
     still needs them.

- [#210](https://github.com/sQVe/stomme/pull/210)
  [`2ce1923`](https://github.com/sQVe/stomme/commit/2ce192366c060e1ae97a626e198ce731471ef913) Thanks
  [@sQVe](https://github.com/sQVe)! - Drop mutation testing from the shared foundation. Shared ADR
  0042 covers only the size and structure review signals. The release no longer pins
  `@sqve/mutation`, so `stomme sync` leaves that package alone. Remove `@sqve/mutation` and its
  Stryker setup from projects that still use it.

- [#213](https://github.com/sQVe/stomme/pull/213)
  [`9286106`](https://github.com/sQVe/stomme/commit/928610699491c6c726bfffade0e117f98627c1bc) Thanks
  [@sQVe](https://github.com/sQVe)! - Move the shared rule lists out of ADRs 0001 to 0012 into the
  coding, TypeScript and Effect guides and five on-demand topic guides. The topic guides are
  structure, documentation, testing, ratchet and compatibility. The ADRs keep their decisions and
  link the guide sections that hold their rules. The OCR rules read role blocks from the structure
  guide and link the topic guides. The managed `AGENTS.md` block links them too and states the law
  test rule.

- [#217](https://github.com/sQVe/stomme/pull/217)
  [`02a9828`](https://github.com/sQVe/stomme/commit/02a9828dace5c2d317b3530cad56bd40ae268717) Thanks
  [@sQVe](https://github.com/sQVe)! - Give projects a shared verification layout. A new verification
  guide and shared ADRs 0048–0057 say where journeys and laws live and how to choose a check.
  `stomme init` adds `verification/README.md`.

  - `law-change` reports each added, edited, or deleted file in `verification/laws/` or a
    `tests/laws/` folder against the target branch. Label the pull request `stomme:law-change` after
    the owner approves. Outside a pull request, such as in a pre-commit hook, the check prints a
    notice and does not fail. A pull request run that cannot read its event file still fails.
  - `stomme init` now runs and type-checks tests under `tests/`, where law checks live. Existing
    projects can add `tests/**/*.test.ts` and `tests/**/*.test.tsx` to the Vitest `include`, and
    `tests/**/*.ts` and `tests/**/*.tsx` to the `tsconfig.json` `include`.
  - `required-part` requires `verification/README.md` once `verification/` exists. A project without
    `verification/` keeps passing.
  - Add `labeled` and `unlabeled` to the pull request triggers of the workflow that runs
    `stomme check`, if they are missing, so the new label reruns it.

  To adopt, add `verification/README.md` from a new project's starter files, and move any written
  law into `verification/laws/`.

- [#214](https://github.com/sQVe/stomme/pull/214)
  [`581a466`](https://github.com/sQVe/stomme/commit/581a4667e6734b819fa769d1b3479d990ddee0e4) Thanks
  [@sQVe](https://github.com/sQVe)! - Replace the shared ADRs 0001 to 0012 with 35 short ADRs,
  numbered 0013 to 0047. Each new ADR records one decision. The ADR template in the shared ADRs and
  in the starter `docs/adr/` now has four sections: Context, Decision, Consequences and Alternatives
  considered. Its only metadata is Date and Status. The index lists the old ADRs in its Retired
  table.

  Links from a project to an old shared ADR file break. Under the `synced-link` rule, `stomme check`
  reports broken relative links from the project's `.md` files into `docs/stomme/`. It skips folders
  whose names start with `.` and folders such as `node_modules`, `dist`, and `fixtures`. Point each
  link at the new file in `docs/stomme/shared/adr/`. A link to a heading may need to point at the
  guide that now holds the rule instead. `stomme check` does not check URLs, such as a GitHub link
  to an old ADR. It also does not check prose citations by number, such as "shared ADR 0008". Update
  them by hand.

  Each old ADR and the new ADRs that replace it:

  | Old ADR | Title                                                    | New ADRs               |
  | ------- | -------------------------------------------------------- | ---------------------- |
  | 0001    | Documentation scope and the ADR process                  | 0013, 0014, 0015, 0047 |
  | 0002    | Capability modules with a project-owned import table     | 0016, 0017, 0018, 0019 |
  | 0003    | Owner folders, entry files, and file names               | 0020, 0021, 0022       |
  | 0004    | Shared roles, TypeScript, and framework layers           | 0023, 0024, 0025, 0026 |
  | 0005    | Typed results, throws for bugs, and parsing once         | 0027, 0028, 0029, 0030 |
  | 0006    | Narrow side effects, as records of functions by default  | 0031, 0032, 0033       |
  | 0007    | Test placement, names, and fakes                         | 0039, 0040, 0041       |
  | 0008    | Drop backwards compatibility by default                  | 0034, 0035, 0036       |
  | 0009    | Size and structure as review signals                     | 0042                   |
  | 0010    | Recorded violations with a stale check and a growth gate | 0043, 0044             |
  | 0011    | A weakened-test ratchet against the target branch        | 0044, 0045, 0046       |
  | 0012    | Effect for errors and services under the `effect` layer  | 0037, 0038             |

- [#208](https://github.com/sQVe/stomme/pull/208)
  [`a87fedd`](https://github.com/sQVe/stomme/commit/a87feddd4e0195813478b3945f6cf39aeb455315) Thanks
  [@sQVe](https://github.com/sQVe)! - Extend `weakened-test` in `stomme check` to catch three more
  ways tests are weakened. Existing projects may fail after updating:

  - Deleted property test declarations (`prop(`, `it.prop(`, `test.prop(`, `it.effect.prop(`,
    `it.live.prop(`, `it.scoped.prop(`, `it.scopedLive.prop(`, and their `.skip`/`.only` variants)
    are now reported, and added `.skip` property forms fail as test skips. Forms without `it` or
    `test`, such as `prop(` and `effect.prop(`, count only in a `.test` or `.spec` file or a file
    that names `@effect/vitest`. Replacing a property test with another kind of test, or the other
    way around, counts as a deletion even when the name stays.
  - Added `.todo(` calls (`it.todo(`, `test.todo(`, `describe.todo(`, `suite.todo(`, and Effect
    `.todo(` variants), and chains such as `it.concurrent.todo(`, now fail as test skips.
  - Added `// Stryker disable` and `/* Stryker disable` comments now fail as suppressions.

### Patch Changes

- [#200](https://github.com/sQVe/stomme/pull/200)
  [`7cc1263`](https://github.com/sQVe/stomme/commit/7cc12638da9cf495b4b6638f9b893433d5b3366c) Thanks
  [@sQVe](https://github.com/sQVe)! - Clarify the synced file-naming ADR, general coding guide, and
  Effect guide without changing their rules. Document the `refs/remotes/origin/main` requirement for
  `stomme check` in the starter `docs/development.md` and list ordered adoption steps in the CLI
  README.

- [#207](https://github.com/sQVe/stomme/pull/207)
  [`de147bc`](https://github.com/sQVe/stomme/commit/de147bcb94ced8fb611fe73579036813c072613c) Thanks
  [@sQVe](https://github.com/sQVe)! - Turn on the Effect diagnostics for environment, console,
  clock, fetch, random and timer globals and for `Data.TaggedError` in the `effect` starter. Allow
  `layer()` with `buildPerTest: true` in the Effect guide, and state that stomme's layout rules win
  over Effect UI's docs.

- [#204](https://github.com/sQVe/stomme/pull/204)
  [`1b0b6af`](https://github.com/sQVe/stomme/commit/1b0b6af9e0db42d1fe4760b6193742f5912df0aa) Thanks
  [@sQVe](https://github.com/sQVe)! - Include the `effectUi` preset from `@sqve/stomme-style` in the
  generated `vite.config.ts` when `stomme init` selects the `effect-ui` layer, and update the Effect
  UI guide to say `stomme init` adds the preset for `effect-ui` projects while projects lacking it
  must add it manually.

- [#206](https://github.com/sQVe/stomme/pull/206)
  [`25bc0b9`](https://github.com/sQVe/stomme/commit/25bc0b9d167d97fa1725f7bddc0ecb9d5e71a0f8) Thanks
  [@sQVe](https://github.com/sQVe)! - Stop exporting the internal `isOwnValueBinding` helper in
  `@sqve/stomme-style` after enabling Knip dead-code checks across the workspace.

- [#203](https://github.com/sQVe/stomme/pull/203)
  [`3d67f32`](https://github.com/sQVe/stomme/commit/3d67f323f1906bca9530c415a030a39ab62fe85b) Thanks
  [@sQVe](https://github.com/sQVe)! - Refuse `stomme guides` when the target folder is owned by a
  project's `stomme sync`, leaving the project's synced files unchanged. Give an edited `AGENTS.md`
  managed block its own `stomme sync` refusal message advising the user to undo the edit or remove
  only the marked block.

- [#207](https://github.com/sQVe/stomme/pull/207)
  [`de147bc`](https://github.com/sQVe/stomme/commit/de147bcb94ced8fb611fe73579036813c072613c) Thanks
  [@sQVe](https://github.com/sQVe)! - Add a table to the starter `docs/development.md` that names
  the smallest checks for each kind of change.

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
