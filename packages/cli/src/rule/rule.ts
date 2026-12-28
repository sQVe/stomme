import type { ConfigFile } from '../config/schema.ts';
import type { LayerName } from '../layer/layer.ts';

export type RuleOwner = 'common' | 'typescript' | { readonly layer: LayerName };

// `unenforced` names what a partly enforced rule does not detect.
export type Enforcement =
  | { readonly kind: 'enforced'; readonly checker: string; readonly unenforced?: string }
  | { readonly kind: 'checkerPending' }
  | { readonly kind: 'pluginOwned'; readonly checker: string; readonly tests: string }
  | { readonly kind: 'guidanceOnly' }
  | { readonly kind: 'projectLocal' };

export interface RuleMetadata {
  readonly summary: string;
  readonly owner: RuleOwner;
  readonly applies: string;
  readonly fields: readonly (keyof ConfigFile)[];
  readonly enforcement: Enforcement;
}

export const rules = {
  'no-stomme': {
    summary: 'The project has a `stomme.toml`.',
    owner: 'common',
    applies: 'always',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/config/config.ts' },
  },
  'broken-installation': {
    summary:
      '`stomme.toml` is a regular file of valid TOML that matches the schema, selects a valid layer set, and has a closed module table.',
    owner: 'common',
    applies: '`stomme.toml` exists',
    fields: [
      'schema',
      'full_check',
      'layers',
      'roles',
      'violations',
      'large_files',
      'exceptions',
      'modules',
    ],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/config/config.ts' },
  },
  'role-name': {
    summary: 'Every role name in `[roles]` is one of the shared roles.',
    owner: 'common',
    applies: '`stomme.toml` is valid',
    fields: ['roles'],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/role.ts' },
  },
  'role-path': {
    summary: 'Every role path is a relative folder inside the project, and no two roles share one.',
    owner: 'common',
    applies: '`stomme.toml` is valid',
    fields: ['roles'],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/role.ts' },
  },
  'role-imports': {
    summary:
      'An import between role paths follows the role directions, with or without module rows.',
    owner: 'common',
    applies: 'the project has roles',
    fields: ['roles'],
    enforcement: {
      kind: 'pluginOwned',
      checker: 'packages/style/src/imports/rules/roleImports.ts',
      tests: 'packages/style/src/imports/rules/roleImports.test.ts',
    },
  },
  'violation-stale': {
    summary:
      'Every entry in `[[violations]]` for a rule this package checks matches a reported problem.',
    owner: 'common',
    applies: '`stomme.toml` is valid',
    fields: ['violations'],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/rule/violation.ts' },
  },
  'violation-growth': {
    summary: '`[[violations]]` does not grow against the target branch.',
    owner: 'common',
    applies: '`stomme.toml` is valid and has entries',
    fields: ['violations'],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/rule/violation.ts' },
  },
  'weakened-test': {
    summary:
      'A change adds no skip, todo, or suppression against the target branch. Deleted test cases require `stomme:deleted-tests` on a pull request. Outside a pull request they are notices.',
    owner: 'common',
    applies: '`stomme.toml` is valid',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/weakenedTest/weakenedTest.ts' },
  },
  'law-change': {
    summary:
      'A change adds, edits, or deletes no file in `verification/laws/` or a `tests/laws/` folder against the target branch, unless the pull request carries `stomme:law-change`. Outside a pull request it is a notice.',
    owner: 'common',
    applies: '`stomme.toml` is valid',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/lawChange.ts' },
  },
  'crowded-folder': {
    summary:
      'A change does not raise the number of names over 20 in the folders that hold code, summed over the project, against the target branch.',
    owner: 'common',
    applies: '`stomme.toml` is valid',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/sizeLimit/crowdedFolder.ts' },
  },
  'large-file': {
    summary:
      'A change does not raise the number of TypeScript lines over 800 in a production file, or over 1,000 in any other file, summed over the project, against the target branch. A file in `large_files` has its own limit, and the change that brings the file back under the shared one removes its entry.',
    owner: 'common',
    applies: '`stomme.toml` is valid',
    fields: ['large_files'],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/sizeLimit/largeFile.ts' },
  },
  'required-part': {
    summary:
      'Every required file exists. A root `package.json` with `"private": true` makes `LICENSE` optional, and `verification/README.md` is required once `verification/` exists.',
    owner: 'common',
    applies: 'always',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/requiredParts.ts' },
  },
  'synced-files': {
    summary:
      '`docs/stomme/` equals the owned set, and its record matches the files and the version.',
    owner: 'common',
    applies: '`stomme.toml` is valid',
    fields: ['layers'],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/sync/drift.ts' },
  },
  'synced-link': {
    summary:
      "A link from a project's own Markdown file into `docs/stomme/` names an existing file, and an anchor on a Markdown target names a heading there.",
    owner: 'common',
    applies: 'always',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/projectLinks.ts' },
  },
  'agents-block': {
    summary:
      '`AGENTS.md` holds the managed block between its markers, and its record matches the block.',
    owner: 'common',
    applies: '`stomme.toml` is valid and `AGENTS.md` exists',
    fields: ['full_check', 'layers'],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/sync/drift.ts' },
  },
  'package-pin': {
    summary:
      'A pinned package or `@sqve/stomme` in the root `package.json` has the exact version that the installed stomme requires.',
    owner: 'common',
    applies: 'the root `package.json` exists',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/sync/packagePins.ts' },
  },
  'workflow-pin': {
    summary:
      'A call to a reusable stomme workflow pins a release commit with the installed stomme version as a `# v<version>` comment.',
    owner: 'common',
    applies: 'always',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/workflowPin.ts' },
  },
  'layer-declared': {
    summary: 'A project lists the layer of each framework the CLI detects.',
    owner: 'common',
    applies: 'the CLI detects a framework that has a layer',
    fields: ['layers'],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/layer/use.ts' },
  },
  'adr-file-name': {
    summary: 'An ADR file is named `NNNN-slug.md` with a kebab-case slug.',
    owner: 'common',
    applies: '`docs/adr/README.md` exists',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/adr/problems.ts' },
  },
  'adr-duplicate-number': {
    summary: 'No two ADR files share a number.',
    owner: 'common',
    applies: '`docs/adr/README.md` exists',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/adr/problems.ts' },
  },
  'adr-heading': {
    summary:
      "An ADR's first heading is the level-one heading `ADR NNNN: Title` with its own number.",
    owner: 'common',
    applies: '`docs/adr/README.md` exists',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/adr/problems.ts' },
  },
  'adr-retired-number': {
    summary: 'No ADR file uses a number from the Retired table.',
    owner: 'common',
    applies: '`docs/adr/README.md` exists',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/adr/problems.ts' },
  },
  'adr-index-count': {
    summary: 'The ADR index lists each ADR file once.',
    owner: 'common',
    applies: '`docs/adr/README.md` exists',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/adr/problems.ts' },
  },
  'adr-index-label': {
    summary: "An ADR index entry's label is the ADR's number and title.",
    owner: 'common',
    applies: '`docs/adr/README.md` exists',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/adr/problems.ts' },
  },
  'adr-index-missing-file': {
    summary: 'Every file the ADR index lists exists.',
    owner: 'common',
    applies: '`docs/adr/README.md` exists',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/adr/problems.ts' },
  },
  'adr-index-entry': {
    summary:
      "Every link in the ADR index's Index section is a list item that holds only `[NNNN: Title](./NNNN-slug.md)`, and every item of the section's own lists has a link or a nested list.",
    owner: 'common',
    applies: '`docs/adr/README.md` exists',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/adr/problems.ts' },
  },
  'module-imports': {
    summary: 'Imports follow the module table: a module imports only the modules its row allows.',
    owner: 'common',
    applies: 'the project has a module table',
    fields: ['modules'],
    enforcement: {
      kind: 'pluginOwned',
      checker: 'packages/style/src/imports/rules/moduleBoundaries.ts',
      tests: 'packages/style/src/imports/rules/moduleBoundaries.test.ts',
    },
  },
  'module-listed': {
    summary:
      'A file in the source root belongs to a module unless it is a `.test.ts` or `.test.tsx` file or is under `fixtures/`. The source root is `src/` beside the nearest `package.json`. Without a manifest, it is the nearest `src/` ancestor.',
    owner: 'common',
    applies: 'the project has a module table',
    fields: ['modules'],
    enforcement: {
      kind: 'pluginOwned',
      checker: 'packages/style/src/imports/rules/moduleBoundaries.ts',
      tests: 'packages/style/src/imports/rules/moduleBoundaries.test.ts',
    },
  },
  'module-row-path': {
    summary: 'Every path in a module row exists.',
    owner: 'common',
    applies: '`stomme.toml` is valid',
    fields: ['modules'],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/moduleTable/rowPath.ts' },
  },
  'module-table-order': {
    summary:
      'Module rows and their lists are sorted as written and contain no duplicates. Compare public paths after normalization for duplicates.',
    owner: 'typescript',
    applies: 'the project has a module table',
    fields: ['modules'],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/moduleTable/order.ts' },
  },
  'module-private-file': {
    summary: 'Other modules use a closed folder module through its entry or public files only.',
    owner: 'common',
    applies: 'the project has a module table',
    fields: ['modules'],
    enforcement: {
      kind: 'pluginOwned',
      checker: 'packages/style/src/imports/rules/moduleBoundaries.ts',
      tests: 'packages/style/src/imports/rules/moduleBoundaries.test.ts',
    },
  },
  'composition-root-import': {
    summary:
      'When production wiring lives in a separate composition root, the entry point may load it. Other capability modules do not import it.',
    owner: 'typescript',
    applies: 'the project has a composition root',
    fields: [],
    enforcement: { kind: 'projectLocal' },
  },
  'extension-isolation': {
    summary: 'An extension does not import another extension.',
    owner: 'typescript',
    applies: 'the project has extensions',
    fields: [],
    enforcement: { kind: 'projectLocal' },
  },
  'extension-direction': {
    summary: 'A shared module does not import an extension.',
    owner: 'typescript',
    applies: 'the project has extensions',
    fields: [],
    enforcement: { kind: 'projectLocal' },
  },
  'literal-import': {
    summary: 'A dynamic import names a literal path, not a computed one.',
    owner: 'typescript',
    applies: 'the project has a module table',
    fields: ['modules'],
    enforcement: {
      kind: 'pluginOwned',
      checker: 'packages/style/src/imports/rules/moduleBoundaries.ts',
      tests: 'packages/style/src/imports/rules/moduleBoundaries.test.ts',
    },
  },
  'pure-module-effects': {
    summary:
      'A registered pure module performs no reads or effects and imports only types and other pure modules.',
    owner: 'typescript',
    applies: 'the project registers pure modules',
    fields: [],
    enforcement: { kind: 'projectLocal' },
  },
  'typescript-file-case': {
    summary:
      'A TypeScript file name is camelCase, or PascalCase for a file that mainly exports one class or one component that a selected layer names in PascalCase.',
    owner: 'typescript',
    applies: 'always',
    fields: ['layers'],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/fileName/fileName.ts' },
  },
  'typescript-catch-all-name': {
    summary: 'A TypeScript file or folder is not named after a catch-all.',
    owner: 'typescript',
    applies: 'always',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/fileName/fileName.ts' },
  },
  'no-index-file': {
    summary: 'Source folders hold no index files.',
    owner: 'typescript',
    applies: 'always',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/fileName/fileName.ts' },
  },
  'folder-noun-repeat': {
    summary:
      "A production file inside a folder does not start with the folder's name followed by a capital letter, except the entry file.",
    owner: 'typescript',
    applies: 'always',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/fileName/fileName.ts' },
  },
  'entry-outside-folder': {
    summary:
      'A production file `x.ts` does not sit beside a folder `x/` with production files directly inside it and no entry file `x/x.ts`.',
    owner: 'typescript',
    applies: 'always',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/fileName/fileName.ts' },
  },
  'one-file-folder': {
    summary:
      'A module that owns one production source file is a flat file. Exclude files claimed by a row with a longer path. A flat file still follows `entry-outside-folder`.',
    owner: 'typescript',
    applies: 'always',
    fields: [],
    enforcement: { kind: 'projectLocal' },
  },
  'folder-module-entry': {
    summary: 'A folder module has an entry file named after its folder.',
    owner: 'typescript',
    applies: '`stomme.toml` is valid',
    fields: ['modules'],
    enforcement: {
      kind: 'enforced',
      checker: 'packages/cli/src/moduleTable/rowPath.ts',
      unenforced: 'a folder module without a row, and an open row',
    },
  },
  'test-file-name': {
    summary: 'A source test file is named after a module beside it.',
    owner: 'typescript',
    applies: 'always',
    fields: [],
    enforcement: { kind: 'enforced', checker: 'packages/cli/src/fileName/fileName.ts' },
  },
  'fixture-import': {
    summary: 'Production code does not load fixtures or import test support.',
    owner: 'typescript',
    applies: 'always',
    fields: [],
    enforcement: { kind: 'projectLocal' },
  },
  'versioned-record': {
    summary:
      'A versioned record format has a version literal and current, newer, and malformed fixtures.',
    owner: 'typescript',
    applies: 'the project writes versioned records',
    fields: [],
    enforcement: { kind: 'projectLocal' },
  },
  'test-project': {
    summary: 'Every test file belongs to exactly one test project.',
    owner: 'typescript',
    applies: 'the project splits tests into projects',
    fields: [],
    enforcement: { kind: 'projectLocal' },
  },
  'test-environment': {
    summary: 'The cached test tasks declare every environment variable that test code reads.',
    owner: 'typescript',
    applies: 'the project caches test tasks',
    fields: [],
    enforcement: { kind: 'projectLocal' },
  },
  'effect-pin': {
    summary:
      '`effect` and every `@effect/*` package that releases with it pin one exact version, and each upgrade counts as breaking.',
    owner: { layer: 'effect' },
    applies: 'a package that imports `effect` or an `effect/*` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-diagnostics': {
    summary:
      'The check type-checks each Effect package with `effect-tsgo`, so its errors, warnings, and suggestions fail it.',
    owner: { layer: 'effect' },
    applies: 'a package that imports `effect` or an `effect/*` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-pure-code': {
    summary: 'Domain calculations return plain values and run without an Effect runtime.',
    owner: { layer: 'effect' },
    applies: 'a package that imports `effect` or an `effect/*` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-signature': {
    summary:
      'An exported function that returns an `Effect` writes out its full type, and a function whose body is a generator uses `Effect.fn`.',
    owner: { layer: 'effect' },
    applies: 'a package that imports `effect` or an `effect/*` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-run-edge': {
    summary: 'Only an entry point or an individual test runs an `Effect`.',
    owner: { layer: 'effect' },
    applies: 'a package that imports `effect` or an `effect/*` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-tagged-error': {
    summary: 'A failure a caller branches on is its own `Schema.TaggedError` class.',
    owner: { layer: 'effect' },
    applies: 'a package that imports `effect` or an `effect/*` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-defect': {
    summary: 'A bug is a defect, never in the error channel.',
    owner: { layer: 'effect' },
    applies: 'a package that imports `effect` or an `effect/*` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-schema-boundary': {
    summary:
      'Untrusted data is parsed once at entry with Effect Schema or a checked binary frame decoder with a tagged error.',
    owner: { layer: 'effect' },
    applies: 'a package that imports `effect` or an `effect/*` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-service': {
    summary: 'A side effect reaches code as a service that the code yields.',
    owner: { layer: 'effect' },
    applies: 'a package that imports `effect` or an `effect/*` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-provide-entry': {
    summary:
      'The entry point provides the layers, once, unless a layer that requires `effect` replaces this rule in the `ui` and `app` roles.',
    owner: { layer: 'effect' },
    applies: 'a package that imports `effect` or an `effect/*` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-test-run': {
    summary:
      'A test that runs an `Effect` uses `it.effect` from `@effect/vitest` and provides or builds its own layers.',
    owner: { layer: 'effect' },
    applies: 'a package that imports `effect` or an `effect/*` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-ui-role': {
    summary: '`effect/ui` modules are imported only in the `ui`, `kit`, and `app` roles.',
    owner: { layer: 'effect-ui' },
    applies: 'a package that imports an `effect/ui` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-ui-component-file': {
    summary:
      'A file that mainly exports one component is named after it in PascalCase and uses `.ts`.',
    owner: { layer: 'effect-ui' },
    applies: 'a package that imports an `effect/ui` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-ui-message-name': {
    summary: "Messages, events, commands, and mounts follow Effect UI's naming doc.",
    owner: { layer: 'effect-ui' },
    applies: 'a package that imports an `effect/ui` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-ui-command-home': {
    summary: 'A command lives in the file of the component that runs it.',
    owner: { layer: 'effect-ui' },
    applies: 'a package that imports an `effect/ui` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-ui-provide': {
    summary: 'In the `ui` and `app` roles, a component provides its domain layers in its own file.',
    owner: { layer: 'effect-ui' },
    applies: 'a package that imports an `effect/ui` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-ui-example': {
    summary: "A component's UI library examples sit beside it and change with it.",
    owner: { layer: 'effect-ui' },
    applies: 'a project that installs `@sqve/stomme-ui-library`',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'effect-ui-test': {
    summary: "Component tests use Effect UI's `Story`, `Scene`, or `Play`.",
    owner: { layer: 'effect-ui' },
    applies: 'a package that imports an `effect/ui` module',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'react-jsx-extension': {
    summary: 'Only a file that contains JSX uses `.tsx`.',
    owner: { layer: 'react' },
    applies: 'always',
    fields: [],
    enforcement: { kind: 'guidanceOnly' },
  },
  'react-component-file': {
    summary: 'A file that mainly exports one component is named after it in PascalCase.',
    owner: { layer: 'react' },
    applies: 'always',
    fields: [],
    enforcement: { kind: 'checkerPending' },
  },
  'react-test-placement': {
    summary:
      'A `.tsx` unit test sits beside its owner as `<owner>.test.tsx` or `<owner><Behavior>.test.tsx`.',
    owner: { layer: 'react' },
    applies: 'always',
    fields: [],
    enforcement: { kind: 'checkerPending' },
  },
} as const satisfies Record<string, RuleMetadata>;

export type Rule = keyof typeof rules;

// A rule whose check runs in this package, so it has a fixture pair that the check must pass.
export type CheckedRule = {
  [Id in Rule]: (typeof rules)[Id]['enforcement'] extends { readonly kind: 'enforced' }
    ? Id
    : never;
}[Rule];

export const isRule = (id: string): id is Rule => Object.hasOwn(rules, id);

export const ruleIds: readonly Rule[] = Object.keys(rules).filter((id) => isRule(id));

const fixtureRoot = 'packages/cli/tests/fixtures/rules';

// Paths are relative to the repository root.
export const ruleFixtures = (id: Rule): string => `${fixtureRoot}/${id}`;
