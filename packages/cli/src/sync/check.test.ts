import { unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { minimalConfigText } from '../../tests/completeProject.ts';
import { linkTo, readText, refusalOf, removeFolder, writeText } from '../../tests/fileTree.ts';
import { fixtureRelease } from '../../tests/fixtureRelease.ts';
import { pathsAndRules } from '../../tests/pathsAndRules.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { parseConfig } from '../config/text.ts';
import { checkPackageManifest, checkSynced } from './check.ts';
import type { Release } from './foundation.ts';
import { syncProject } from './sync.ts';

type Step = (root: string) => Effect.Effect<unknown, unknown, FileSystem.FileSystem>;

const configText = `${minimalConfigText}layers = ["effect"]\n`;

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

const makeFolder = Effect.fn('makeFolder')(function* (root: string, path: string) {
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
const checked = Effect.fn('checked')(function* (
  files: Readonly<Record<string, string>>,
  change: Step,
  { config = configText, release = fixtureRelease }: { config?: string; release?: Release } = {},
) {
  const root = yield* writeProject(files);

  yield* change(root);

  return pathsAndRules(yield* checkSynced(root, configOf(config), release));
});

// Syncs the project first, so each test starts from a folder without drift.
const checkedAfterSync = (change: Step, compared = {}) =>
  checked(
    projectFiles,
    (root) => Effect.andThen(syncProject(root, fixtureRelease), change(root)),
    compared,
  );

it.effect('checkSynced reports a project that was never synced at its missing record', () =>
  Effect.gen(function* () {
    const problems = yield* checked(projectFiles, () => Effect.void);

    expect(problems[0]).toEqual([recordPath, 'synced-files']);
    expect(problems).toContainEqual(['docs/stomme/shared/coding.md', 'synced-files']);
    expect(problems).toContainEqual(['AGENTS.md', 'agents-block']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced reports nothing for a project that was just synced', () =>
  Effect.gen(function* () {
    const result = yield* checkedAfterSync(() => Effect.void);

    expect(result).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced ignores a staging file that sync removes', () =>
  Effect.gen(function* () {
    const path = 'docs/stomme/shared/.stomme-staging.1.0.rules.md';
    const problems = yield* checkedAfterSync((root) => writeText(root, path, 'leftover'));

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced reports generated OCR text when a project rule changes', () =>
  Effect.gen(function* () {
    const rulePath = '.opencodereview/rule.json';
    const rules = '{"rules":[{"name":"source","path":"src/**","rule":"First rule."}]}';
    const files = { ...projectFiles, [rulePath]: rules };

    const problems = yield* checked(files, (root) =>
      Effect.andThen(syncProject(root, fixtureRelease), () =>
        writeText(root, rulePath, rules.replace('First rule.', 'Updated rule.')),
      ),
    );

    expect(problems).toEqual([['docs/stomme/ocr-rules/source.md', 'synced-files']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced reports a project OCR rule file it cannot read', () =>
  Effect.gen(function* () {
    const path = '.opencodereview/rule.json';
    const problems = yield* checkedAfterSync((root) => writeText(root, path, 'not JSON'));

    expect(problems).toEqual([[path, 'synced-files']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced reports guide problems alongside an invalid project OCR rule file', () =>
  Effect.gen(function* () {
    const rulePath = '.opencodereview/rule.json';
    const rules = '{"rules":[{"name":"source","path":"src/**","rule":"First rule."}]}';
    const files = { ...projectFiles, [rulePath]: rules };
    const edited = 'docs/stomme/shared/coding.md';
    const retired = 'docs/stomme/shared/retired.md';
    const extra = 'docs/stomme/notes.md';

    const problems = yield* checked(files, (root) =>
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
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkSynced reports an edited generated OCR manifest alongside an invalid project rule file',
  () =>
    Effect.gen(function* () {
      const rulePath = '.opencodereview/rule.json';
      const manifest = 'docs/stomme/ocr-rules.json';

      const problems = yield* checkedAfterSync((root) =>
        Effect.gen(function* () {
          yield* writeText(root, rulePath, 'not JSON');
          yield* writeText(root, manifest, '{}\n');
        }),
      );

      expect(problems).toEqual([
        [rulePath, 'synced-files'],
        [manifest, 'synced-files'],
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'is not TOML', text: 'not toml\n' },
  { name: 'stomme 0.2 wrote', text: 'schema = 1\nversion = "0.2.14"\n' },
  {
    name: 'names a file outside the folder',
    text: 'schema = 2\nversion = "1.2.3"\n\n[files]\n"../a.md" = "' + '0'.repeat(64) + '"\n',
  },
])('checkSynced reports a record that $name', ({ text }) =>
  Effect.gen(function* () {
    const problems = yield* checkedAfterSync((root) => writeText(root, recordPath, text));

    expect(problems).toEqual([[recordPath, 'synced-files']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced reports a record that is not valid UTF-8', () =>
  Effect.gen(function* () {
    const result = yield* checkedAfterSync(writeBytes(recordPath, invalidUtf8));

    expect(result).toEqual([[recordPath, 'synced-files']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced reports the record of another stomme version', () =>
  Effect.gen(function* () {
    const release = { ...fixtureRelease, version: '1.2.4' };

    const result = yield* checkedAfterSync(() => Effect.void, { release });

    expect(result).toEqual([[recordPath, 'synced-files']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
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
])('checkSynced reports $name', ({ change, path }) =>
  Effect.gen(function* () {
    const result = yield* checkedAfterSync(change);

    expect(result).toEqual([[path, 'synced-files']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced reports the guide of a layer that stomme.toml no longer lists', () =>
  Effect.gen(function* () {
    const problems = yield* checkedAfterSync(() => Effect.void, { config: minimalConfigText });

    expect(problems).toEqual([
      ['docs/stomme/ocr-rules/typescript.md', 'synced-files'],
      ['docs/stomme/layers/effect/guide.md', 'synced-files'],
      ['AGENTS.md', 'agents-block'],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced reports a synced file that the release changed', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject(projectFiles);
    const foundation = yield* writeProject({});

    yield* fileSystem.copy(fixtureRelease.foundation, foundation);
    yield* syncProject(root, fixtureRelease);
    yield* writeText(foundation, 'shared/rules.md', '# Rules\n\nNew.\n');

    const release = { ...fixtureRelease, foundation };

    const problems = pathsAndRules(yield* checkSynced(root, configOf(configText), release));

    expect(problems).toEqual([['docs/stomme/shared/rules.md', 'synced-files']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const blockReported = [['AGENTS.md', 'agents-block']];

it.effect.each([
  {
    name: 'an edited managed block',
    change: (root: string) =>
      Effect.flatMap(readText(root, 'AGENTS.md'), (text) =>
        writeText(root, 'AGENTS.md', text.replace('## Shared rules', '## Rules')),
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
])('checkSynced reports AGENTS.md for $name', ({ change }) =>
  Effect.gen(function* () {
    const result = yield* checkedAfterSync(change);

    expect(result).toEqual(blockReported);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced reports the managed block after the full check in stomme.toml changed', () =>
  Effect.gen(function* () {
    const config = configText.replace('"run", "check"', '"check"');

    const result = yield* checkedAfterSync(() => Effect.void, { config });

    expect(result).toEqual(blockReported);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced reports no managed block for a project without AGENTS.md', () =>
  Effect.gen(function* () {
    const result = yield* checkedAfterSync((root) => removeFolder(root, 'AGENTS.md'));

    expect(result).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkSynced accepts a byte order mark and other line ends outside the managed block',
  () =>
    Effect.gen(function* () {
      const files = { ...projectFiles, 'AGENTS.md': '\uFEFF# Project\r\n\r\nOwn text.\r\n' };

      const problems = yield* checked(files, (root) => syncProject(root, fixtureRelease));

      expect(problems).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced compares the managed block when the record is missing', () =>
  Effect.gen(function* () {
    const withoutRecord = yield* checkedAfterSync((root) => removeFolder(root, recordPath));

    const edited = yield* checkedAfterSync((root) =>
      Effect.gen(function* () {
        const text = yield* readText(root, 'AGENTS.md');

        yield* removeFolder(root, recordPath);
        yield* writeText(root, 'AGENTS.md', text.replace('## Shared rules', '## Rules'));
      }),
    );

    expect(withoutRecord).toEqual([[recordPath, 'synced-files']]);
    expect(edited).toEqual([[recordPath, 'synced-files'], ...blockReported]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const pinsChecked = Effect.fn('pinsChecked')(function* (
  files: Readonly<Record<string, string>>,
  change: Step = () => Effect.void,
) {
  const root = yield* writeProject(files);

  yield* change(root);

  const manifest = yield* checkPackageManifest(
    root,
    fixtureRelease.packagePins,
    fixtureRelease.version,
  );

  return pathsAndRules(manifest.problems);
});

const pinReported = [['package.json', 'package-pin']];
const pinnedManifest = '{"devDependencies":{"@sqve/stomme-style":"1.2.3"}}';

it.effect.each([
  {
    name: 'another version of a stomme package',
    text: '{"dependencies":{"@sqve/mutation":"0.2.0"}}',
  },
  {
    name: 'a non-exact @sqve/stomme version',
    text: `{"devDependencies":{"@sqve/stomme":"^${fixtureRelease.version}"}}`,
  },
  { name: 'text that is not JSON', text: '{ not json' },
])('checkPackageManifest reports a package.json with $name', ({ text }) =>
  Effect.gen(function* () {
    const result = yield* pinsChecked({ 'package.json': text });

    expect(result).toEqual(pinReported);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  {
    name: 'a folder where the file belongs',
    change: (root: string) =>
      Effect.andThen(removeFolder(root, 'package.json'), () => makeFolder(root, 'package.json')),
  },
  { name: 'a symbolic link where the file belongs', change: linkAway('package.json') },
  { name: 'a file that is not valid UTF-8', change: writeBytes('package.json', invalidUtf8) },
])('checkPackageManifest reports package.json for $name', ({ change }) =>
  Effect.gen(function* () {
    const result = yield* pinsChecked({ 'package.json': pinnedManifest }, change);

    expect(result).toEqual(pinReported);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkPackageManifest accepts the pins of the release and a byte order mark', () =>
  Effect.gen(function* () {
    const result = yield* pinsChecked({ 'package.json': `﻿${pinnedManifest}` });

    expect(result).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkPackageManifest reports nothing for a project without a package.json', () =>
  Effect.gen(function* () {
    const result = yield* pinsChecked({ 'stomme.toml': configText });

    expect(result).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('sync and check report an entry with a non-UTF-8 name', () =>
  Effect.gen(function* () {
    const [problems, synced] = yield* Effect.gen(function* () {
      const root = yield* writeProject(projectFiles);

      yield* syncProject(root, fixtureRelease);

      const rawPath = Buffer.concat([Buffer.from(`${root}/docs/stomme/x`), Uint8Array.of(0xff)]);

      yield* Effect.promise(() => writeFile(rawPath, ''));

      return yield* Effect.gen(function* () {
        const result = yield* Effect.result(syncProject(root, fixtureRelease));
        const found = yield* checkSynced(root, configOf(configText), fixtureRelease);

        return [pathsAndRules(found), refusalOf(result)] as const;
      }).pipe(Effect.ensuring(Effect.promise(() => unlink(rawPath))));
    });

    const path = 'docs/stomme/x\uFFFD';

    expect(problems).toEqual([[path, 'synced-files']]);
    expect(synced).toEqual({ reason: 'not-a-file', path });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSynced reports a managed block that would link to a symbolic link', () =>
  Effect.gen(function* () {
    const result = yield* checkedAfterSync(linkAway('docs/adr/README.md'));

    expect(result).toEqual(blockReported);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'missing', change: (root: string) => removeFolder(root, recordPath) },
  { name: 'malformed', change: (root: string) => writeText(root, recordPath, '{') },
])('checkSynced reports an edited file with a $name record', ({ change }) =>
  Effect.gen(function* () {
    const path = 'docs/stomme/shared/coding.md';

    const problems = yield* checkedAfterSync((root) =>
      Effect.andThen(change(root), () => writeText(root, path, 'edited\n')),
    );

    expect(problems).toEqual([
      [recordPath, 'synced-files'],
      [path, 'synced-files'],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  {
    name: 'a symbolic link',
    path: 'docs/stomme/layers/effect',
    reason: 'symbolic-link',
    dropped: 'docs/stomme/layers/effect/guide.md',
    config: minimalConfigText,
    change: linkAway('docs/stomme/layers/effect'),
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
  ({ path, reason, dropped, config, change }) =>
    Effect.gen(function* () {
      const [problems, refusal] = yield* Effect.gen(function* () {
        const root = yield* writeProject(projectFiles);

        yield* syncProject(root, fixtureRelease);
        yield* writeText(root, 'stomme.toml', config);
        yield* change(root);

        const synced = yield* Effect.result(syncProject(root, fixtureRelease));
        const findings = yield* checkSynced(root, configOf(config), fixtureRelease);

        return [pathsAndRules(findings), refusalOf(synced)] as const;
      });

      expect(refusal).toEqual({ path, reason });
      expect(problems).toContainEqual([path, 'synced-files']);
      expect(problems).not.toContainEqual([dropped, 'synced-files']);
    }).pipe(Effect.provide(NodeServices.layer)),
);
