import { unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { minimalConfigText } from '../../tests/completeProject.ts';
import { linkTo, readText, refusalOf, removeFolder, writeText } from '../../tests/fileTree.ts';
import { fixtureRelease } from '../../tests/fixtureRelease.ts';
import { pathsAndRules } from '../../tests/pathsAndRules.ts';
import { runOnDisk } from '../../tests/runOnDisk.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { parseConfig } from '../config/configText.ts';
import { syncProject } from './sync.ts';
import { checkPackagePins, checkSynced } from './syncCheck.ts';

type Step = (root: string) => Effect.Effect<unknown, unknown, FileSystem.FileSystem>;

const configText = `${minimalConfigText}layers = ["pi"]\n`;

const projectFiles = {
  'stomme.toml': configText,
  'AGENTS.md': '# Project\n\nOwn text.\n',
  'docs/adr/README.md': '# Project ADRs\n',
};

const recordPath = 'docs/stomme/.sync-record.toml';
const invalidUtf8 = Uint8Array.of(0xff, 0xfe);

const configOf = (text: string) => {
  const parsed = parseConfig(text);

  if (parsed.kind !== 'valid') {
    throw new Error('the test config is not valid');
  }

  return parsed.config;
};

const writeBytes =
  (path: string, bytes: Uint8Array): Step =>
  (root) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      yield* fileSystem.writeFile(join(root, path), bytes);
    });

const makeFolder = (root: string, path: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    yield* fileSystem.makeDirectory(join(root, path));
  });

// Replaces the path with a link to a copy of it outside the synced folder.
const linkAway =
  (path: string): Step =>
  (root) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      yield* fileSystem.rename(join(root, path), join(root, 'moved'));
      yield* linkTo(root, 'moved', path);
    });

// Checks a project after the change, with the config and the release the check should compare.
const checked = (
  files: Readonly<Record<string, string>>,
  change: Step,
  { config = configText, release = fixtureRelease } = {},
) =>
  runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject(files);

      yield* change(root);

      return pathsAndRules(yield* checkSynced(root, configOf(config), release));
    }),
  );

// Syncs the project first, so each test starts from a folder without drift.
const checkedAfterSync = (change: Step, compared = {}) =>
  checked(
    projectFiles,
    (root) => Effect.andThen(syncProject(root, fixtureRelease), change(root)),
    compared,
  );

it('checkSynced reports a project that was never synced at its missing record', async () => {
  const problems = await checked(projectFiles, () => Effect.void);

  expect(problems[0]).toEqual([recordPath, 'synced-files']);
  expect(problems).toContainEqual(['docs/stomme/shared/coding.md', 'synced-files']);
  expect(problems).toContainEqual(['AGENTS.md', 'agents-block']);
});

it('checkSynced reports nothing for a project that was just synced', async () => {
  expect(await checkedAfterSync(() => Effect.void)).toEqual([]);
});

it('checkSynced ignores a staging file that sync removes', async () => {
  const path = 'docs/stomme/shared/.stomme-staging.1.0.rules.md';
  const problems = await checkedAfterSync((root) => writeText(root, path, 'leftover'));

  expect(problems).toEqual([]);
});

it('checkSynced reports generated OCR text when a project rule changes', async () => {
  const rulePath = '.opencodereview/rule.json';
  const rules = '{"rules":[{"name":"source","path":"src/**","rule":"First rule."}]}';
  const files = { ...projectFiles, [rulePath]: rules };

  const problems = await checked(files, (root) =>
    Effect.andThen(syncProject(root, fixtureRelease), () =>
      writeText(root, rulePath, rules.replace('First rule.', 'Updated rule.')),
    ),
  );

  expect(problems).toEqual([['docs/stomme/ocr-rules/source.md', 'synced-files']]);
});

it('checkSynced reports a project OCR rule file it cannot read', async () => {
  const path = '.opencodereview/rule.json';
  const problems = await checkedAfterSync((root) => writeText(root, path, 'not JSON'));

  expect(problems).toEqual([[path, 'synced-files']]);
});

it('checkSynced reports guide problems alongside an invalid project OCR rule file', async () => {
  const rulePath = '.opencodereview/rule.json';
  const rules = '{"rules":[{"name":"source","path":"src/**","rule":"First rule."}]}';
  const files = { ...projectFiles, [rulePath]: rules };
  const edited = 'docs/stomme/shared/coding.md';
  const retired = 'docs/stomme/shared/retired.md';
  const extra = 'docs/stomme/notes.md';

  const problems = await checked(files, (root) =>
    Effect.gen(function* () {
      yield* syncProject(root, fixtureRelease);
      yield* writeText(root, rulePath, 'not JSON');
      yield* writeText(root, edited, 'edited\n');
      yield* writeText(root, extra, 'notes\n');

      const record = yield* readText(root, recordPath);
      const retiredEntry = '"shared/retired.md" = "' + '0'.repeat(64) + '"\n';

      yield* writeText(root, recordPath, record + retiredEntry);
    }),
  );

  expect(problems).toEqual([
    [rulePath, 'synced-files'],
    [edited, 'synced-files'],
    [retired, 'synced-files'],
    [extra, 'synced-files'],
  ]);
});

it('checkSynced reports an edited generated OCR manifest alongside an invalid project rule file', async () => {
  const rulePath = '.opencodereview/rule.json';
  const manifest = 'docs/stomme/ocr-rules.json';

  const problems = await checkedAfterSync((root) =>
    Effect.gen(function* () {
      yield* writeText(root, rulePath, 'not JSON');
      yield* writeText(root, manifest, '{}\n');
    }),
  );

  expect(problems).toEqual([
    [rulePath, 'synced-files'],
    [manifest, 'synced-files'],
  ]);
});

it.each([
  { name: 'is not TOML', text: 'not toml\n' },
  { name: 'stomme 0.2 wrote', text: 'schema = 1\nversion = "0.2.14"\n' },
  {
    name: 'names a file outside the folder',
    text: 'schema = 2\nversion = "1.2.3"\n\n[files]\n"../a.md" = "' + '0'.repeat(64) + '"\n',
  },
])('checkSynced reports a record that $name', async ({ text }) => {
  const problems = await checkedAfterSync((root) => writeText(root, recordPath, text));

  expect(problems).toEqual([[recordPath, 'synced-files']]);
});

it('checkSynced reports a record that is not valid UTF-8', async () => {
  expect(await checkedAfterSync(writeBytes(recordPath, invalidUtf8))).toEqual([
    [recordPath, 'synced-files'],
  ]);
});

it('checkSynced reports the record of another stomme version', async () => {
  const release = { ...fixtureRelease, version: '1.2.4' };

  expect(await checkedAfterSync(() => Effect.void, { release })).toEqual([
    [recordPath, 'synced-files'],
  ]);
});

it.each([
  {
    name: 'an edited synced file',
    change: (root: string) => writeText(root, 'docs/stomme/shared/coding.md', 'edited\n'),
    path: 'docs/stomme/shared/coding.md',
  },
  {
    name: 'a missing synced file',
    change: (root: string) => removeFolder(root, 'docs/stomme/shared/coding.md'),
    path: 'docs/stomme/shared/coding.md',
  },
  {
    name: 'a folder where a synced file belongs',
    change: (root: string) =>
      Effect.andThen(removeFolder(root, 'docs/stomme/shared/rules.md'), () =>
        makeFolder(root, 'docs/stomme/shared/rules.md'),
      ),
    path: 'docs/stomme/shared/rules.md',
  },
  {
    name: 'a file below the folder that is named as the record',
    change: (root: string) => writeText(root, 'docs/stomme/shared/.sync-record.toml', ''),
    path: 'docs/stomme/shared/.sync-record.toml',
  },
  {
    name: 'a symbolic link that stomme does not own',
    change: (root: string) => linkTo(root, 'AGENTS.md', 'docs/stomme/agents.md'),
    path: 'docs/stomme/agents.md',
  },
  {
    name: 'a symbolic link named like a staging file',
    change: (root: string) => linkTo(root, 'AGENTS.md', 'docs/stomme/.stomme-staging.1.0.rules.md'),
    path: 'docs/stomme/.stomme-staging.1.0.rules.md',
  },
  {
    name: 'a symbolic link to a copy where a synced file belongs',
    change: linkAway('docs/stomme/shared/coding.md'),
    path: 'docs/stomme/shared/coding.md',
  },
  { name: 'a symbolic link where the docs folder belongs', change: linkAway('docs'), path: 'docs' },
  {
    name: 'a symbolic link where the synced folder belongs',
    change: linkAway('docs/stomme'),
    path: 'docs/stomme',
  },
  {
    name: 'a symbolic link where a folder of synced files belongs, once',
    change: linkAway('docs/stomme/shared'),
    path: 'docs/stomme/shared',
  },
  {
    name: 'a file where a folder of synced files belongs, once',
    change: (root: string) =>
      Effect.andThen(removeFolder(root, 'docs/stomme/shared'), () =>
        writeText(root, 'docs/stomme/shared', ''),
      ),
    path: 'docs/stomme/shared',
  },
  {
    name: 'a file that stomme does not own',
    change: (root: string) => writeText(root, 'docs/stomme/notes/mine.md', 'mine\n'),
    path: 'docs/stomme/notes/mine.md',
  },
])('checkSynced reports $name', async ({ change, path }) => {
  expect(await checkedAfterSync(change)).toEqual([[path, 'synced-files']]);
});

it('checkSynced reports the guide of a layer that stomme.toml no longer lists', async () => {
  const problems = await checkedAfterSync(() => Effect.void, { config: minimalConfigText });

  expect(problems).toEqual([
    ['docs/stomme/ocr-rules/typescript.md', 'synced-files'],
    ['docs/stomme/layers/pi/guide.md', 'synced-files'],
    ['AGENTS.md', 'agents-block'],
  ]);
});

it('checkSynced reports a synced file that the release changed', async () => {
  const problems = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject(projectFiles);
      const foundation = yield* writeProject({});

      yield* fileSystem.copy(fixtureRelease.foundation, foundation);
      yield* syncProject(root, fixtureRelease);
      yield* writeText(foundation, 'shared/rules.md', '# Rules\n\nNew.\n');

      const release = { ...fixtureRelease, foundation };

      return pathsAndRules(yield* checkSynced(root, configOf(configText), release));
    }),
  );

  expect(problems).toEqual([['docs/stomme/shared/rules.md', 'synced-files']]);
});

const blockReported = [['AGENTS.md', 'agents-block']];

it.each([
  {
    name: 'an edited managed block',
    change: (root: string) =>
      Effect.flatMap(readText(root, 'AGENTS.md'), (text) =>
        writeText(root, 'AGENTS.md', text.replace('# Shared rules', '# Rules')),
      ),
  },
  {
    name: 'a file without the managed block',
    change: (root: string) => writeText(root, 'AGENTS.md', '# Project\n'),
  },
  {
    name: 'a folder where the file belongs',
    change: (root: string) =>
      Effect.andThen(removeFolder(root, 'AGENTS.md'), () => makeFolder(root, 'AGENTS.md')),
  },
  { name: 'a symbolic link where the file belongs', change: linkAway('AGENTS.md') },
  { name: 'a file that is not valid UTF-8', change: writeBytes('AGENTS.md', invalidUtf8) },
])('checkSynced reports AGENTS.md for $name', async ({ change }) => {
  expect(await checkedAfterSync(change)).toEqual(blockReported);
});

it('checkSynced reports the managed block after the full check in stomme.toml changed', async () => {
  const config = configText.replace('"run", "check"', '"check"');

  expect(await checkedAfterSync(() => Effect.void, { config })).toEqual(blockReported);
});

it('checkSynced reports no managed block for a project without AGENTS.md', async () => {
  expect(await checkedAfterSync((root) => removeFolder(root, 'AGENTS.md'))).toEqual([]);
});

it('checkSynced accepts a byte order mark and other line ends outside the managed block', async () => {
  const files = { ...projectFiles, 'AGENTS.md': '\uFEFF# Project\r\n\r\nOwn text.\r\n' };

  const problems = await checked(files, (root) => syncProject(root, fixtureRelease));

  expect(problems).toEqual([]);
});

it('checkSynced compares the managed block when the record is missing', async () => {
  const withoutRecord = await checkedAfterSync((root) => removeFolder(root, recordPath));

  const edited = await checkedAfterSync((root) =>
    Effect.gen(function* () {
      const text = yield* readText(root, 'AGENTS.md');

      yield* removeFolder(root, recordPath);
      yield* writeText(root, 'AGENTS.md', text.replace('# Shared rules', '# Rules'));
    }),
  );

  expect(withoutRecord).toEqual([[recordPath, 'synced-files']]);
  expect(edited).toEqual([[recordPath, 'synced-files'], ...blockReported]);
});

const pinsChecked = (files: Readonly<Record<string, string>>, change: Step = () => Effect.void) =>
  runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject(files);

      yield* change(root);

      return pathsAndRules(yield* checkPackagePins(root, fixtureRelease.packagePins));
    }),
  );

const pinReported = [['package.json', 'package-pin']];
const pinnedManifest = '{"devDependencies":{"@sqve/stomme-ts-style":"1.2.3"}}';

it.each([
  {
    name: 'another version of a stomme package',
    text: '{"dependencies":{"@sqve/mutation":"0.2.0"}}',
  },
  { name: 'text that is not JSON', text: '{ not json' },
])('checkPackagePins reports a package.json with $name', async ({ text }) => {
  expect(await pinsChecked({ 'package.json': text })).toEqual(pinReported);
});

it.each([
  {
    name: 'a folder where the file belongs',
    change: (root: string) =>
      Effect.andThen(removeFolder(root, 'package.json'), () => makeFolder(root, 'package.json')),
  },
  { name: 'a symbolic link where the file belongs', change: linkAway('package.json') },
  { name: 'a file that is not valid UTF-8', change: writeBytes('package.json', invalidUtf8) },
])('checkPackagePins reports package.json for $name', async ({ change }) => {
  expect(await pinsChecked({ 'package.json': pinnedManifest }, change)).toEqual(pinReported);
});

it('checkPackagePins accepts the pins of the release and a byte order mark', async () => {
  expect(await pinsChecked({ 'package.json': `﻿${pinnedManifest}` })).toEqual([]);
});

it('checkPackagePins reports nothing for a project without a package.json', async () => {
  expect(await pinsChecked({ 'stomme.toml': configText })).toEqual([]);
});

it('sync and check report an entry with a non-UTF-8 name', async () => {
  const [problems, synced] = await runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject(projectFiles);

      yield* syncProject(root, fixtureRelease);

      const rawPath = Buffer.concat([Buffer.from(`${root}/docs/stomme/x`), Uint8Array.of(0xff)]);

      yield* Effect.promise(() => writeFile(rawPath, ''));

      return yield* Effect.gen(function* () {
        const result = yield* Effect.result(syncProject(root, fixtureRelease));
        const found = yield* checkSynced(root, configOf(configText), fixtureRelease);

        return [pathsAndRules(found), refusalOf(result)] as const;
      }).pipe(Effect.ensuring(Effect.promise(() => unlink(rawPath))));
    }),
  );

  const path = 'docs/stomme/x\uFFFD';

  expect(problems).toEqual([[path, 'synced-files']]);
  expect(synced).toEqual({ reason: 'not-a-file', path });
});

it('checkSynced reports a managed block that would link to a symbolic link', async () => {
  expect(await checkedAfterSync(linkAway('docs/adr/README.md'))).toEqual(blockReported);
});

it.each([
  { name: 'missing', change: (root: string) => removeFolder(root, recordPath) },
  { name: 'malformed', change: (root: string) => writeText(root, recordPath, '{') },
])('checkSynced reports an edited file with a $name record', async ({ change }) => {
  const path = 'docs/stomme/shared/coding.md';

  const problems = await checkedAfterSync((root) =>
    Effect.andThen(change(root), () => writeText(root, path, 'edited\n')),
  );

  expect(problems).toEqual([
    [recordPath, 'synced-files'],
    [path, 'synced-files'],
  ]);
});

it.each([
  {
    name: 'a symbolic link',
    path: 'docs/stomme/layers/pi',
    reason: 'symbolic-link',
    dropped: 'docs/stomme/layers/pi/guide.md',
    config: minimalConfigText,
    change: linkAway('docs/stomme/layers/pi'),
  },
  {
    name: 'a regular file',
    path: 'docs/stomme/shared/coding.md',
    reason: 'not-a-folder',
    dropped: 'docs/stomme/shared/coding.md/x.md',
    config: configText,
    change: (root: string) =>
      Effect.gen(function* () {
        const record = yield* readText(root, recordPath);
        const child = '"shared/coding.md/x.md" = "' + '0'.repeat(64) + '"\n';

        yield* writeText(root, recordPath, record + child);
      }),
  },
])(
  'checkSynced reports $name blocking access to a dropped file at its parent path',
  async ({ path, reason, dropped, config, change }) => {
    const [problems, refusal] = await runOnDisk(
      Effect.gen(function* () {
        const root = yield* writeProject(projectFiles);

        yield* syncProject(root, fixtureRelease);
        yield* writeText(root, 'stomme.toml', config);
        yield* change(root);

        const synced = yield* Effect.result(syncProject(root, fixtureRelease));
        const findings = yield* checkSynced(root, configOf(config), fixtureRelease);

        return [pathsAndRules(findings), refusalOf(synced)] as const;
      }),
    );

    expect(refusal).toEqual({ path, reason });
    expect(problems).toContainEqual([path, 'synced-files']);
    expect(problems).not.toContainEqual([dropped, 'synced-files']);
  },
);
