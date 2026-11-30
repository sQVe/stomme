# Changelog

## 0.2.14

- `stomme` 0.2.14.
- `@sqve/stomme-ts-style` 1.0.0.
- `@sqve/stomme-ts-imports` 0.2.14.
- `@sqve/mutation` 0.2.0.

Changes:

- `fix(packages): keep packages.toml in step with local package versions`. The pin for
  `@sqve/stomme-ts-style` moves to 1.0.0, the version `packages/style/package.json` declares and
  npm serves. A new test compares every pin in `packages.toml` with the local `package.json` that
  carries the same name, so `cargo xtask check` fails and names the package, the pinned version,
  the manifest version, and the manifest path when they disagree. A pin with no local manifest,
  such as `@sqve/mutation`, is skipped. `stomme check` embeds `packages.toml`, so it now asks a
  project that declares the package for style 1.0.0, which requires `vite-plus` 1.6.0 (#133).
- `refactor(stomme-cli): pass the remaining check and init file calls through records`. The managed
  `AGENTS.md` block, each owned file, the required-part file test, and `stomme init`'s empty-folder
  check now reach the file system through the records their modules already take, so a test can
  make each one fail. `stomme check` now reports a `.pi/tau.json` read error when it checks the
  managed block, before it walks the synced tree, and `stomme init` lists the whole folder before
  it rejects a non-empty one (#132).
- `fix(ocr): report a rejected resume instead of the provider failure`. A resumed OCR review that
  the coverage check rejects after the first attempt failed on the provider reported the first
  attempt's provider failure and dropped the rejection. The run now reports the resumed attempt's
  own reason: its recorded failure, its coverage rejection, or the last line of its error output.
  No retry, posting, marker, or coverage-verdict rule changes (#131).
- `fix(check): run the actionlint that mise.toml pins`. The `actionlint` step ran the first
  `actionlint` on `PATH`, so the pin did not decide the version, and a host with 1.7.12 could hang
  writing a large script to shellcheck's stdin. The step now runs the absolute path that `mise which
  actionlint` resolves from the root `mise.toml`. When mise is missing or `mise which` fails, the
  step fails, names the pin and its install commands, and runs no other `actionlint`. CI and the
  setup guide drop their manual `PATH` step (#125).
- The other five changes are tests. The classifier harness is tied to the workflow step it runs,
  the check tests assert the lint name, the member pattern, and the absolute role path guard, and
  the mutation helpers are asserted through their own output and write their fake commands through
  a child process (#126 to #130).
- The binary changes in this release, so an update to 0.2.14 brings the style package pin. A
  reusable workflow file changed as well, and it carries the OCR fix. The embedded guides did not
  change, so a syncing project commits no new guide. An updating project moves its pins to the
  `v0.2.14` release commit.

## 0.2.13

- `stomme` 0.2.13.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/stomme-ts-imports` 0.2.13.
- `@sqve/mutation` 0.2.0.

Changes:

- `refactor(sync): pass file effects through a function record`. `stomme sync`, `stomme init`,
  `stomme guides`, and `stomme check` now reach the file system through a record of functions
  instead of calling `std::fs` directly, and one adapter in `main` holds the real calls. A test can
  now make a rename or a cleanup removal fail and read what the caller reports. A project sees the
  same files and the same content (#120).
- `refactor(sync): pass the remaining file reads through function records`. The sync lock,
  `stomme guides`, the full check, the OCR rule file, and the synced-tree walk read through a record
  as well, so a read or a lock that fails is covered by a test. The walk keeps its order, its error
  variants, and its reported paths (#123).
- Both changes are refactors, so an update to 0.2.13 changes nothing a project sees. They ship
  because the shared guide on side effects already asks for this shape, and the tests build their
  fakes on it, so a later change that adds a file effect follows the same record. The binary is
  rebuilt for this release, and the embedded guides did not change, so a syncing project commits no
  new guide. An updating project moves its pins to the `v0.2.13` release commit.

## 0.2.12

- `stomme` 0.2.12.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/stomme-ts-imports` 0.2.12.
- `@sqve/mutation` 0.2.0.

Changes:

- `refactor(check): clear the collected module check review findings`. The module check is split
  into smaller functions, shares one visibility rule, one manifest-path helper and one
  invalid-manifest diagnostic, and its tests share fixtures. The same change reads `const`, `mut`
  and `dyn` paths and nested double references, so an edition-2015 leading-colon path after a
  pointer type or `dyn` is now reported, and one after a generic that holds a double reference is
  no longer reported (#106).
- `fix(check): report private files over the lookup budget`. A module graph that needed more than the
  lookup budget cold reported nothing, so a `use` that reached a private file hid the key. The budget
  now charges only a lookup that computes a new answer, so a memo hit spends nothing, and the same
  graph reports the same key as a smaller graph of the same shape (#110).
- The binary changes in this release, so an update to 0.2.12 brings both changes. The embedded
  guides did not change in this release, so a syncing project commits no new guide. An updating
  project moves its pins to the `v0.2.12` release commit.

## 0.2.11

- `stomme` 0.2.11.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/stomme-ts-imports` 0.2.11.
- `@sqve/mutation` 0.2.0.

Changes:

- `fix(check): keep the module memo inside the walk that fills it`. A `use` that alone spent the
  whole lookup budget reported no keys, while the same `use` reported its private-file keys once
  another `use` warmed the memo, because the memo outlived the walk that filled it. The memo now
  lives in `Walk`, so every `use` starts from the same state (#103).
- `fix(guide): state a Drop cleanup form the check accepts`. The Rust guide asked for `eprintln!`
  under an `#[expect(clippy::print_stderr)]`, and `stomme check` rejects a change that adds the
  suppression, so a change that followed the guide could not pass its own check. The guide now names
  the `io::stderr()` form (#104).
- The binary changes in this release, so an update to 0.2.11 brings both fixes. The embedded Rust
  guide changed as well, so a syncing project commits the new guide. An updating project moves its
  pins to the `v0.2.11` release commit.

## 0.2.10

- `stomme` 0.2.10.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/stomme-ts-imports` 0.2.10.
- `@sqve/mutation` 0.2.0.

Changes:

- `stomme check` keys the module memo by the walk context it depends on. `lookup` cached a value under
  place, name, visibility, and namespace although the value also depended on which pairs were open
  on the walk stack, so one `use` reported a different private file depending on which uses ran
  before it. A memo entry now carries the pairs its computation touched and the stack height it
  reached, and a hit is used only when none of those pairs is open. The stored height also lets a hit
  report the depth limit its own computation would have reached (#99).
- The OCR workflow posts the coverage of the result the run posted. A run that resumed a partial
  review posted the first result, but the coverage command rejected the resumed result and the
  classify step had already replaced the first result's coverage with the rejected one, so the posted
  summary comment had no coverage section. The classify step now keeps the posted result's coverage
  file and verdict, and a classified resume the run did not post keeps its own file and verdict,
  which only the job summary shows (#100).
- The binary changes in this release, so an update to 0.2.10 brings the `stomme check` memo fix. A
  reusable workflow file changed as well, and it carries the OCR coverage fix, so an updating project
  moves its pins to the `v0.2.10` release commit.

## 0.2.9

- `stomme` 0.2.9.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/stomme-ts-imports` 0.2.9.
- `@sqve/mutation` 0.2.0.

Changes:

- `stomme check` follows a `use` alias as a path prefix, and reads a value path as the item it names
  rather than a module of the same name. It also lets a `pub(crate)` re-export, and a `pub(super)`
  re-export in a module directly under the crate root, reach the files they re-export, and reads a
  package's edition from its manifest so an edition-2015 path can resolve from the crate root (#85).
- A module walk fails with an error that names the limit when it needs more than 256 open lookup
  frames, instead of recursing until the stack overflows. A lookup result is cached only when no cut
  shortened it, so a cycle no longer changes which file a later `use` reports (#96).
- `cargo xtask mutation` gives each run its own folder under `target/mutants/runs` for its diff, its
  cargo-mutants output, and its build copies, so two local runs in one checkout no longer share
  them. A run keeps its debug log under `target/mutants/logs`, and a run removes entries older than
  24 hours by their modification time before it starts (#97).
- The binary changes in this release, so an update to 0.2.9 brings the two `stomme check` fixes. No
  reusable workflow file changed. The pins in an updating project still move to the `v0.2.9` release
  commit, because a pin comment must equal the `stomme.toml` version.

## 0.2.8

- `stomme` 0.2.8.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/stomme-ts-imports` 0.2.8.
- `@sqve/mutation` 0.2.0.

Changes:

- Post a finding below the severity floor in the summary comment instead of as an inline thread, so
  a fix push does not commission another review. The floor is `medium` on a full review and `high`
  on a scoped one. One posting step now posts the result of every run, so the copy for the resumed
  path is gone.
- The binary is unchanged since 0.2.7. This release carries the reusable workflow, so a project
  reaches it through the release commit its caller workflow pins.

## 0.2.7

- `stomme` 0.2.7.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/stomme-ts-imports` 0.2.7.
- `@sqve/mutation` 0.2.0.

Changes:

- Run the OCR review on the scope since the last complete review, so a force push or a rebase
  reviews only the new lines. The reusable workflow runs `ocr review` itself, takes the review base
  from `stomme ocr-scope`, and reviews the whole pull request on every doubt. It advances its
  checkpoint only past a run that reports every selected file as reviewed.
- The binary is unchanged since 0.2.6. This release carries the reusable workflow, so a project
  reaches it through the release commit its caller workflow pins.

## 0.2.6

- `stomme` 0.2.6.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/stomme-ts-imports` 0.2.6.
- `@sqve/mutation` 0.2.0.

Changes:

- Add `stomme ocr-scope --reviewed <ref> --reviewed-base <ref> --base <ref> --head <ref>`, which
  builds the review base since the last complete Open Code Review run and grafts it onto the head,
  so a force push or a rebase leaves only the new lines in scope.
- Normalize a module entry and public path when the config is read, so `./src/a.rs` and
  `src//a.rs` reach the module check instead of matching no file and passing silently.
- Reject an invalid dependency, lock, and Clippy config value, and follow the documented precedence
  between the config files.
- Count a package in `optionalDependencies` as a layer dependency, as for the other dependency
  fields.
- Name `.clippy.toml` first as the effective Clippy config, and describe the runtime search from the
  crate manifest directory or `CLIPPY_CONF_DIR`.
- Accept an acronym stem as PascalCase, so `ReportUI` sits in the family of `Report`.
- Reject a TOML date or timestamp in place of a Cargo dependency, which Cargo refuses when a
  package inherits it.
- Read a fence after the list markers of a line and inside a block quote, so a fenced link on a
  list marker line is not an ADR index entry and its sample is not an invalid entry.
- Read the ADR index section and the retired table through the shared scanner, so a heading or a
  table row inside a fence or an HTML comment no longer ends the section or retires a number. The
  check also reads the index lines once and hands them to both readers.
- Report an ADR file-name problem only for a file, and read the ADR heading only from a line that is
  a heading, so a folder named like an ADR and a `#hashtag` line above the title are not problems.
- Start the Release workflow only on a `v` tag, so a Changesets package tag such as
  `@sqve/stomme-ts-imports@0.2.6` no longer starts a run whose plan job cannot parse its version.
- Read a trigger form the release tag guard used to skip, such as a `tags-ignore:` filter or a
  commented trigger key, as a tag push, and fail on a trigger line it cannot read, so the guard
  rejects every workflow that can start on a tag outside the `v` family.
- Run the sync workflow's branch code without the app token, and push from a separate job that
  reads only the bundle entry from the artifact, so a push by another actor cannot use the token.
- Add timeouts, concurrency groups, and least-privilege tokens to the workflows.

## 0.2.5

- `stomme` 0.2.5.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/stomme-ts-imports` 0.2.5.
- `@sqve/mutation` 0.2.0.

Changes:

- Leave a synced file alone when its content would not change, so `stomme sync` no longer replaces
  `docs/stomme/.sync-record.toml` on every run and a file watcher sees no change.
- Read the current directory only to resolve a relative `stomme guides` destination, so an absolute
  destination works in a folder that has been deleted.
- Lock the folder a run writes for its whole plan and write, so two syncs on one folder wait for
  each other instead of removing a staging file the other run is about to publish.
- Fail the sync workflow when Git ignores a file the guides refresh wrote, instead of committing an
  incomplete folder.
- End the OCR coverage section only at a marker on a line of its own, so a path that quotes the
  marker cannot end the section early and leave its tail after the new section.
- Retry a provider failure in the OCR check before the check fails. A retry needs every unreviewed
  file to have failed on the provider, and a failure that survives the retries names the provider
  and the files it left unreviewed.
- Read the ADR index and its fences from the content column of each open list item, so a link that
  Markdown renders as indented code is not an entry and a fenced sample is not a heading.
- Follow a glob in a private file, a glob of the crate root or a parent, and a glob module beside a
  value export of the same name in `module-private-file`.
- Add the rule `weakened-test`, which compares the working tree with the target branch and reports
  an added test skip, an added suppression, and a deleted test case.
- Add one clause to every Open Code Review rule entry for each role the project declares, built
  from the role duty blocks in its ADRs and from role-scoped layer rules.
- Match a layout test with an owner of either TypeScript extension, so a `.test.ts` file may sit
  beside a `.tsx` owner.
- Add the rule `workflow-pin`, which refuses a stomme reusable workflow call that pins no release
  commit, and move a project's workflow calls to the release commit in the release gate.

## 0.2.4

- `stomme` 0.2.4.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/stomme-ts-imports` 0.2.4.
- `@sqve/mutation` 0.2.0.

Changes:

- Read arguments as OS strings, so `stomme ocr-coverage <path>` and `stomme guides <folder>` accept
  a path that is not valid UTF-8. A non-text argument is refused with a `stomme:` error that names
  the rejected bytes.
- Escape a path before `stomme ocr-coverage` prints it, so a path with a line break or a backslash
  stays one readable value in the coverage fragment, the excluded block, and the `stomme:` lines.
- Report coverage on a same-head no-op run. The OCR workflow reads the coverage section of that
  head's summary comment and passes only when it reports every selected file as reviewed.
- Post every OCR finding as an inline comment, whatever its severity. The workflow no longer routes
  a low-severity finding into the summary comment. A finding with no line, or an inline post GitHub
  rejects, still lands in the summary comment with the reason.
- Review the TypeScript packages under `packages/` against the TypeScript guide, tests included. A
  project rule that names a language inlines the general guide and that language's guide.
- Write a synced file through a staging file and a rename instead of truncating it in place, so a
  hard link to the file keeps its own contents.

## 0.2.3

- `stomme` 0.2.3.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/stomme-ts-imports` 0.2.3.
- `@sqve/mutation` 0.2.0.

Changes:

- Take an optional `guides-directory` input in the reusable sync workflow. When it is set, the job
  refreshes the shared guides in that folder and commits them with the rest of the sync.
- `stomme init` pins the reusable sync workflow by commit with a version comment. The Renovate
  preset keeps the pin current for the unquoted `uses:` form by converting an existing `@vX.Y.Z`
  call on the project's next stomme update. `stomme sync` does not change the file.
- `stomme sync` writes `docs/stomme/ocr-rules.json`, which composes the selected guides and the
  project's own `.opencodereview/rule.json` into one Open Code Review rule file, and `stomme check`
  reports the file when it is stale or the project file is invalid.
- `stomme ocr-coverage` classifies an Open Code Review result file and fails when the review left
  files unreviewed.
- stomme ships a reusable workflow that reviews a pull request with Open Code Review and leaves a
  summary comment that starts with the review coverage. `stomme init` writes the caller workflow,
  which calls it by release commit, and the release-pin gate checks both callers.
- The Renovate preset keeps both reusable workflow calls current in the `stomme` group.

## 0.2.2

- `stomme` 0.2.2.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/stomme-ts-imports` 0.2.2.
- `@sqve/mutation` 0.2.0.

Changes:

- Follow glob re-exports and crate root and parent aliases when `stomme check` resolves a Rust
  module path for `module-private-file`.
- Make `@sqve/stomme-ts-imports` public, with the same publish config as the style package. Its
  version equals the binary's, and the release script checks it before publishing.
- Say in the rules table that the TypeScript module table is recorded but its rules are not checked
  yet.

## 0.2.1

- `stomme` 0.2.1.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/mutation` 0.2.0.

Changes:

- Add `stomme init` to create a project that passes `stomme check` and its own full check.
- Fix the Herdr starter: its mod now passes Herdr's load check, types, and build, and the project
  has a command that installs the mod and docks it on the right.
- Tell new developers in the starter guides to trust `mise.toml` before `mise install`.
- Compare a pull request with its target branch in `stomme check`, not always with `main`.
- Refuse a `stomme.toml` that is not a regular file.
- Add the rule `adr-file-name`: reject an ADR file with no slug, and decide the ADR index shapes.
- Reject in `stomme sync` a relative `.md` guide link whose `#anchor` matches no heading, and test
  each layer's guide links against the smallest setup that sync accepts.
- Report `module-private-file` in `stomme check` when a Rust path reaches a private file through an
  alias of a whole module, such as `pub use self::attention as renamed;`.
- Exempt only code that compiles under `cfg(test)` from `module-private-file`, found by
  `#[cfg(test)]` attributes. A production module named `tests` is no longer exempt.
- Accept every `stomme.toml` version pin the CLI accepts in the release gate, including a trailing
  comment.
- Fail the release gate on a broken `stomme.toml` link instead of skipping the project.
- Give the release gate token read-only access to contents.
- Write a bare version, such as `0.2.1`, into `mise.toml` from the Renovate preset.

## 0.2.0

- `stomme` 0.2.0.
- `@sqve/stomme-ts-style` 0.4.0.
- `@sqve/mutation` 0.2.0.

Changes:

- Add `stomme guides` to write the shared guides into a directory for a consumer that has no
  `stomme.toml`.
- Turn off `react/react-in-jsx-scope` in the React preset, because the automatic JSX runtime puts
  no `React` in scope.
- Open the release pull request with a GitHub App token, so GitHub starts its required checks.

## 0.1.0

- `stomme` 0.1.0.
- `@sqve/stomme-ts-style` 0.3.0.
- `@sqve/mutation` 0.2.0.
