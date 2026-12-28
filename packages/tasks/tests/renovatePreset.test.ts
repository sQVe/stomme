import { join, matchesGlob } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Schema } from 'effect';

import { repositoryRoot } from '../src/repositoryRoot.ts';

interface Update {
  readonly name: string;
  readonly manager: string;
  readonly packageName: string;
  readonly file: string;
}

const presetPath = 'renovate/stomme.json';
const stomme = 'sQVe/stomme';
const stommePackage = '@sqve/stomme';
const workflowPattern = '/^\\.github\\/workflows\\/[^/]+\\.ya?ml$/';
const originalDigest = '89abcdef0123456789abcdef0123456789abcdef';
const newDigest = '0123456789abcdef0123456789abcdef01234567';
const originalTag = 'v0.2.0';
const newTag = 'v0.2.3';
const workflowKinds = ['sync-update', 'ocr-review'];

const managerSchema = Schema.Struct({
  customType: Schema.String,
  managerFilePatterns: Schema.Array(Schema.String),
  matchStrings: Schema.Array(Schema.String),
  matchStringsStrategy: Schema.optionalKey(Schema.String),
  depNameTemplate: Schema.String,
  packageNameTemplate: Schema.optionalKey(Schema.String),
  datasourceTemplate: Schema.String,
  extractVersionTemplate: Schema.optionalKey(Schema.String),
  autoReplaceStringTemplate: Schema.optionalKey(Schema.String),
});

const matchList = Schema.optionalKey(Schema.Array(Schema.String));

const ruleFields = Schema.Struct({
  matchManagers: matchList,
  matchDepNames: matchList,
  matchPackageNames: matchList,
  matchFileNames: matchList,
  pinDigests: Schema.optionalKey(Schema.Boolean),
  enabled: Schema.optionalKey(Schema.Boolean),
  groupName: Schema.optionalKey(Schema.String),
  groupSlug: Schema.optionalKey(Schema.String),
  groupSingleUpdates: Schema.optionalKey(Schema.Boolean),
  separateMajorMinor: Schema.optionalKey(Schema.Boolean),
});

const ruleSchema = Schema.StructWithRest(ruleFields, [
  Schema.Record(Schema.String, Schema.Unknown),
]);

const presetSchema = Schema.fromJsonString(
  Schema.Struct({
    customManagers: Schema.Array(managerSchema),
    packageRules: Schema.Array(ruleSchema),
  }),
);

const decodePreset = Schema.decodeUnknownSync(presetSchema);

type Manager = typeof managerSchema.Type;
type PackageRule = typeof ruleSchema.Type;

const readPreset = Effect.fn('readPreset')(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const source = yield* fileSystem.readFileString(join(repositoryRoot, presetPath));

  return decodePreset(source);
});

const stommeManagersFor = (managers: readonly Manager[], filePattern: string) =>
  managers.filter(
    (manager) =>
      manager.depNameTemplate === stomme && manager.managerFilePatterns.includes(filePattern),
  );

const readManager = Effect.fn('readManager')(function* (filePattern: string) {
  const { customManagers } = yield* readPreset();
  const [manager] = stommeManagersFor(customManagers, filePattern);

  if (manager === undefined) {
    throw new Error(`${presetPath}: no custom manager for ${filePattern}`);
  }

  return manager;
});

const readPackageRules = Effect.fn('readPackageRules')(function* (manager: string) {
  const { packageRules } = yield* readPreset();

  return packageRules.filter(
    (rule) =>
      (rule.matchManagers ?? []).includes(manager) &&
      (rule.matchPackageNames ?? []).includes(stomme),
  );
});

const matches = (manager: Manager, text: string) =>
  manager.matchStrings.flatMap((pattern) => [...text.matchAll(new RegExp(pattern, 'gu'))]);

const dependencies = (manager: Manager, text: string) =>
  matches(manager, text).map((match) => match.groups);

const rewriteWorkflows = (manager: Manager, text: string, digest: string, tag: string) => {
  const template = manager.autoReplaceStringTemplate;

  if (template === undefined) {
    throw new Error(`${presetPath}: the workflow manager needs an auto-replace template`);
  }

  let rewritten = '';
  let offset = 0;

  for (const match of matches(manager, text)) {
    const kind = match.groups?.depType;

    if (kind === undefined) {
      throw new Error(`${presetPath}: workflow match needs a depType capture`);
    }

    const replacement = template
      .replaceAll('{{depType}}', kind)
      .replaceAll('{{newDigest}}', digest)
      .replaceAll('{{newValue}}', tag);

    rewritten += text.slice(offset, match.index) + replacement;
    offset = match.index + match[0].length;
  }

  return rewritten + text.slice(offset);
};

const reference = (kind: string) => `${stomme}/.github/workflows/${kind}.yml`;

const call = (kind: string, tag: string, digest?: string) => {
  const pin = digest === undefined ? tag : `${digest} # ${tag}`;

  return `    uses: ${reference(kind)}@${pin}\n`;
};

it.effect('leaves the stomme version to the npm package alone', () =>
  Effect.gen(function* () {
    const { customManagers, packageRules } = yield* readPreset();

    expect(
      customManagers.map((manager) => manager.managerFilePatterns),
      presetPath,
    ).toEqual([[workflowPattern]]);

    expect(
      packageRules.filter((rule) => (rule.matchManagers ?? []).includes('mise')),
      presetPath,
    ).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('defines one regex manager that keeps release tags for both reusable workflows', () =>
  Effect.gen(function* () {
    const { customManagers } = yield* readPreset();
    const managers = stommeManagersFor(customManagers, workflowPattern);

    expect(managers, presetPath).toEqual([
      expect.objectContaining({
        customType: 'regex',
        managerFilePatterns: [workflowPattern],
        matchStrings: [expect.any(String)],
        matchStringsStrategy: 'any',
        datasourceTemplate: 'github-releases',
      }),
    ]);

    expect(managers[0], presetPath).not.toHaveProperty('extractVersionTemplate');
  }).pipe(Effect.provide(NodeServices.layer)),
);

const pinForms = [
  { form: 'tag', digest: undefined },
  { form: 'digest and tag comment', digest: originalDigest },
];

const workflowPins = workflowKinds.flatMap((kind) =>
  pinForms.map((pin) => ({ kind, form: pin.form, digest: pin.digest })),
);

it.effect.each(workflowPins)('extracts the $form of a $kind call', ({ kind, digest }) =>
  Effect.gen(function* () {
    const manager = yield* readManager(workflowPattern);

    expect(dependencies(manager, call(kind, originalTag, digest)), presetPath).toEqual([
      { depType: kind, currentValue: originalTag, currentDigest: digest },
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const replacementTags = ['v0.2.3', 'v1.0.0', 'v10.11.12'];

const workflowUpdates = workflowPins.flatMap((pin) =>
  replacementTags.map((tag) => ({ kind: pin.kind, form: pin.form, digest: pin.digest, tag })),
);

it.effect.each(workflowUpdates)(
  'rewrites a $kind $form to a pin that extracts as $tag',
  ({ kind, digest, tag }) =>
    Effect.gen(function* () {
      const manager = yield* readManager(workflowPattern);
      const prefix = 'jobs:\n  update:\n';
      const original = prefix + call(kind, originalTag, digest);
      const rewritten = rewriteWorkflows(manager, original, newDigest, tag);

      expect(rewritten, presetPath).toBe(prefix + call(kind, tag, newDigest));

      expect(dependencies(manager, rewritten), presetPath).toEqual([
        { depType: kind, currentValue: tag, currentDigest: newDigest },
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

const ignoredCalls = workflowPins.flatMap(({ kind, form, digest }) => {
  const source = call(kind, originalTag, digest);
  const pin = digest === undefined ? originalTag : `${digest} # ${originalTag}`;
  const target = `${reference(kind)}@${pin}`;

  return [
    { name: `single-quoted ${kind} ${form}`, text: `    uses: '${target}'\n` },
    { name: `double-quoted ${kind} ${form}`, text: `    uses: "${target}"\n` },
    { name: `${kind} ${form} printed by run`, text: `  - run: |\n    echo "${source.trim()}"\n` },
  ];
});

const mainComments = workflowKinds.map((kind) => ({
  name: `${kind} main comment`,
  text: `    uses: ${reference(kind)}@${originalDigest} # main at 961e6c7, before the next release\n`,
}));

it.effect.each([...ignoredCalls, ...mainComments])('ignores a $name', ({ text }) =>
  Effect.gen(function* () {
    const manager = yield* readManager(workflowPattern);

    expect(dependencies(manager, text), presetPath).toEqual([]);
    expect(rewriteWorkflows(manager, text, newDigest, newTag), presetPath).toBe(text);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const workflowWithBothCalls = (tag: string, digest?: string) =>
  `jobs:\n  sync:\n${call('sync-update', tag, digest)}  review:\n${call('ocr-review', tag, digest)}`;

it.effect('rewrites two calls in the same file independently', () =>
  Effect.gen(function* () {
    const manager = yield* readManager(workflowPattern);

    const original = workflowWithBothCalls(originalTag);
    const rewritten = rewriteWorkflows(manager, original, newDigest, newTag);

    expect(dependencies(manager, original), presetPath).toEqual([
      { depType: 'sync-update', currentValue: originalTag, currentDigest: undefined },
      { depType: 'ocr-review', currentValue: originalTag, currentDigest: undefined },
    ]);

    expect(rewritten, presetPath).toBe(workflowWithBothCalls(newTag, newDigest));

    expect(dependencies(manager, rewritten), presetPath).toEqual([
      { depType: 'sync-update', currentValue: newTag, currentDigest: newDigest },
      { depType: 'ocr-review', currentValue: newTag, currentDigest: newDigest },
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const matchKeys = (rule: PackageRule) =>
  Object.keys(rule)
    .filter((key) => key.startsWith('match'))
    .toSorted();

it.effect('pins custom regex digests only for stomme workflows', () =>
  Effect.gen(function* () {
    const rules = yield* readPackageRules('custom.regex');

    expect(rules, presetPath).toEqual([
      expect.objectContaining({
        matchManagers: ['custom.regex'],
        matchPackageNames: [stomme],
        matchFileNames: ['.github/workflows/**'],
        pinDigests: true,
      }),
    ]);

    expect(rules.map(matchKeys), presetPath).toEqual([
      ['matchFileNames', 'matchManagers', 'matchPackageNames'],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('disables the GitHub Actions manager for the stomme package', () =>
  Effect.gen(function* () {
    const rules = yield* readPackageRules('github-actions');

    expect(rules, presetPath).toEqual([
      expect.objectContaining({
        matchManagers: ['github-actions'],
        matchPackageNames: [stomme],
        enabled: false,
      }),
    ]);

    expect(rules.map(matchKeys), presetPath).toEqual([['matchManagers', 'matchPackageNames']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const listMatches = (allowed: readonly string[] | undefined, value: string) =>
  allowed === undefined || allowed.includes(value);

const fileMatches = (globs: readonly string[] | undefined, file: string) =>
  globs === undefined || globs.some((glob) => matchesGlob(file, glob));

const nameMatches = (rule: PackageRule, name: string) =>
  listMatches(rule.matchPackageNames, name) && listMatches(rule.matchDepNames, name);

const appliesTo = (rule: PackageRule, update: Update) =>
  listMatches(rule.matchManagers, update.manager) &&
  nameMatches(rule, update.packageName) &&
  fileMatches(rule.matchFileNames, update.file);

const settingsFor = (rules: readonly PackageRule[], update: Update) => {
  const settings: Record<string, unknown> = {};

  for (const rule of rules.filter((candidate) => appliesTo(candidate, update))) {
    Object.assign(settings, rule);
  }

  return settings;
};

const stommeUpdates: readonly Update[] = [
  { name: 'pnpm package', manager: 'npm', packageName: stommePackage, file: 'package.json' },
  { name: 'Bun package', manager: 'bun', packageName: stommePackage, file: 'package.json' },
  {
    name: 'sync workflow pin',
    manager: 'custom.regex',
    packageName: stomme,
    file: '.github/workflows/sync-update.yml',
  },
  {
    name: 'OCR workflow pin',
    manager: 'custom.regex',
    packageName: stomme,
    file: '.github/workflows/ocr.yml',
  },
];

it.effect.each(stommeUpdates)('moves the $name in the one stomme update', (update) =>
  Effect.gen(function* () {
    const { packageRules } = yield* readPreset();
    const settings = settingsFor(packageRules, update);

    expect(settings, presetPath).toMatchObject({
      groupName: 'stomme',
      groupSlug: 'stomme',
      groupSingleUpdates: true,
      separateMajorMinor: false,
    });

    expect(settings.enabled, presetPath).not.toBe(false);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('groups the npm package with the workflow pins by package name only', () =>
  Effect.gen(function* () {
    const { customManagers, packageRules } = yield* readPreset();
    const managers = stommeManagersFor(customManagers, workflowPattern);

    const packageNames = managers.map(
      (manager) => manager.packageNameTemplate ?? manager.depNameTemplate,
    );

    const groups = packageRules.filter((rule) => rule.groupSlug === 'stomme');

    expect(packageNames, presetPath).toEqual([stomme]);

    expect(groups, presetPath).toEqual([
      expect.objectContaining({ matchPackageNames: [stomme, stommePackage] }),
    ]);

    expect(groups.map(matchKeys), presetPath).toEqual([['matchPackageNames']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const syncedPackages = ['@sqve/stomme-style', '@sqve/stomme-ui-library', 'vite-plus'];

const pinnedBySync: readonly Update[] = syncedPackages.flatMap((packageName) =>
  ['npm', 'bun'].map((manager) => ({
    name: `${packageName} (${manager})`,
    manager,
    packageName,
    file: 'package.json',
  })),
);

it.effect.each(pinnedBySync)('disables Renovate updates for $name', (update) =>
  Effect.gen(function* () {
    const { packageRules } = yield* readPreset();
    const settings = settingsFor(packageRules, update);

    expect(settings.enabled, presetPath).toBe(false);
  }).pipe(Effect.provide(NodeServices.layer)),
);
