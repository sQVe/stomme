import { join } from 'node:path';

import { Effect, FileSystem, Schema } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../cli/tests/runOnDisk.ts';
import { repositoryRoot } from '../src/repositoryRoot.ts';

const presetPath = 'renovate/stomme.json';
const stomme = 'sQVe/stomme';
const workflowPattern = '/^\\.github\\/workflows\\/[^/]+\\.ya?ml$/';
const configPattern = '/^stomme\\.toml$/';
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
  extractVersion: Schema.optionalKey(Schema.String),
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

const readPreset = () =>
  runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const source = yield* fileSystem.readFileString(join(repositoryRoot, presetPath));

      return decodePreset(source);
    }),
  );

const stommeManagersFor = (managers: readonly Manager[], filePattern: string) =>
  managers.filter(
    (manager) =>
      manager.depNameTemplate === stomme && manager.managerFilePatterns.includes(filePattern),
  );

const readManager = async (filePattern: string): Promise<Manager> => {
  const { customManagers } = await readPreset();
  const [manager] = stommeManagersFor(customManagers, filePattern);

  if (manager === undefined) {
    throw new Error(`${presetPath}: no custom manager for ${filePattern}`);
  }

  return manager;
};

const readPackageRules = async (manager: string): Promise<readonly PackageRule[]> => {
  const { packageRules } = await readPreset();

  return packageRules.filter(
    (rule) =>
      (rule.matchManagers ?? []).includes(manager) &&
      (rule.matchPackageNames ?? []).includes(stomme),
  );
};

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

const releaseVersion = (pattern: string | undefined, tag: string) =>
  pattern === undefined ? undefined : new RegExp(pattern, 'u').exec(tag)?.groups?.version;

const bareReleaseVersions = [
  { tag: originalTag, version: '0.2.0' },
  { tag: 'v0.2.14', version: '0.2.14' },
  { tag: 'v1.0.0', version: '1.0.0' },
];

it('extracts a bare release version for the mise GitHub dependency', async () => {
  const rules = await readPackageRules('mise');

  expect(rules, presetPath).toEqual([
    expect.objectContaining({
      matchManagers: ['mise'],
      matchPackageNames: [stomme],
      matchDepNames: ['github:sQVe/stomme'],
    }),
  ]);

  for (const { tag, version } of bareReleaseVersions) {
    expect(releaseVersion(rules[0]?.extractVersion, tag), `${presetPath}: mise ${tag}`).toBe(
      version,
    );
  }
});

it('matches a root stomme.toml version to a bare GitHub release version', async () => {
  const manager = await readManager(configPattern);
  const fallthrough = 'language = "typescript"\n[project]\nversion = "9.9.9"\n';
  const config = `# Project rules\nversion = "0.2.0"\n${fallthrough}`;

  expect(manager, presetPath).toMatchObject({
    customType: 'regex',
    managerFilePatterns: [configPattern],
    datasourceTemplate: 'github-releases',
  });

  expect(dependencies(manager, config), presetPath).toEqual([{ currentValue: '0.2.0' }]);
  expect(dependencies(manager, fallthrough), presetPath).toEqual([]);

  for (const { tag, version } of bareReleaseVersions) {
    expect(releaseVersion(manager.extractVersionTemplate, tag), `${presetPath}: ${tag}`).toBe(
      version,
    );
  }
});

it('defines one regex manager that keeps release tags for both reusable workflows', async () => {
  const { customManagers } = await readPreset();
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
});

const pinForms = [
  { form: 'tag', digest: undefined },
  { form: 'digest and tag comment', digest: originalDigest },
];

const workflowPins = workflowKinds.flatMap((kind) =>
  pinForms.map((pin) => ({ kind, form: pin.form, digest: pin.digest })),
);

it.each(workflowPins)('extracts the $form of a $kind call', async ({ kind, digest }) => {
  const manager = await readManager(workflowPattern);

  expect(dependencies(manager, call(kind, originalTag, digest)), presetPath).toEqual([
    { depType: kind, currentValue: originalTag, currentDigest: digest },
  ]);
});

const replacementTags = ['v0.2.3', 'v1.0.0', 'v10.11.12'];

const workflowUpdates = workflowPins.flatMap((pin) =>
  replacementTags.map((tag) => ({ kind: pin.kind, form: pin.form, digest: pin.digest, tag })),
);

it.each(workflowUpdates)(
  'rewrites a $kind $form to a pin that extracts as $tag',
  async ({ kind, digest, tag }) => {
    const manager = await readManager(workflowPattern);
    const prefix = 'jobs:\n  update:\n';
    const original = prefix + call(kind, originalTag, digest);
    const rewritten = rewriteWorkflows(manager, original, newDigest, tag);

    expect(rewritten, presetPath).toBe(prefix + call(kind, tag, newDigest));

    expect(dependencies(manager, rewritten), presetPath).toEqual([
      { depType: kind, currentValue: tag, currentDigest: newDigest },
    ]);
  },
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

it.each([...ignoredCalls, ...mainComments])('ignores a $name', async ({ text }) => {
  const manager = await readManager(workflowPattern);

  expect(dependencies(manager, text), presetPath).toEqual([]);
  expect(rewriteWorkflows(manager, text, newDigest, newTag), presetPath).toBe(text);
});

const workflowWithBothCalls = (tag: string, digest?: string) =>
  `jobs:\n  sync:\n${call('sync-update', tag, digest)}  review:\n${call('ocr-review', tag, digest)}`;

it('rewrites two calls in the same file independently', async () => {
  const manager = await readManager(workflowPattern);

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
});

const matchKeys = (rule: PackageRule) =>
  Object.keys(rule)
    .filter((key) => key.startsWith('match'))
    .toSorted();

it('pins custom regex digests only for stomme workflows', async () => {
  const rules = await readPackageRules('custom.regex');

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
});

it('disables the GitHub Actions manager for the stomme package', async () => {
  const rules = await readPackageRules('github-actions');

  expect(rules, presetPath).toEqual([
    expect.objectContaining({
      matchManagers: ['github-actions'],
      matchPackageNames: [stomme],
      enabled: false,
    }),
  ]);

  expect(rules.map(matchKeys), presetPath).toEqual([['matchManagers', 'matchPackageNames']]);
});

it('groups stomme updates together across managers, files and release types', async () => {
  const { customManagers, packageRules } = await readPreset();
  const managers = stommeManagersFor(customManagers, workflowPattern);

  const packageNames = managers.map(
    (manager) => manager.packageNameTemplate ?? manager.depNameTemplate,
  );

  const groups = packageRules.filter((rule) => rule.groupSlug === 'stomme');

  expect(packageNames, presetPath).toEqual([stomme]);

  expect(groups, presetPath).toEqual([
    expect.objectContaining({
      matchPackageNames: [stomme],
      groupName: 'stomme',
      groupSlug: 'stomme',
      groupSingleUpdates: true,
      separateMajorMinor: false,
    }),
  ]);

  expect(groups.map(matchKeys), presetPath).toEqual([['matchPackageNames']]);
});
