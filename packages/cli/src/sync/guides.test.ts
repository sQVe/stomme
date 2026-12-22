import { dirname, join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Result } from 'effect';

import {
  fileExists,
  linkTo,
  refusalOf,
  removeFolder,
  snapshot,
  writeText,
} from '../../tests/fileTree.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { pathFrom } from '../pathKind.ts';
import { writeGuides } from './guides.ts';
import { syncProject } from './sync.ts';

interface Setup {
  readonly directory: string;
  readonly foundation: string;
}

type Step<Value> = (setup: Setup) => Effect.Effect<Value, unknown, FileSystem.FileSystem>;

const foundationFiles = {
  'shared/coding.md': '# Coding\n\nSee [the rules](rules.md).\n',
  'shared/rules.md': '# Rules\n',
  'shared/adr/README.md': '# ADRs\n',
  'shared/adr/0013-document-decisions.md': '# Scope\n',
  'shared/compatibility.md': '# Compatibility\n',
  'shared/documentation.md': '# Documentation\n',
  'shared/ratchet.md': '# Ratchet\n',
  'shared/structure.md': '# Structure\n',
  'shared/stylesheet.md': '# Stylesheet\n',
  'shared/testing.md': '# Testing\n',
  'shared/verification.md': '# Verification\n',
  'languages/typescript/guide.md': '# TypeScript\n',
  'layers/effect/guide.md': '# Effect\n',
  'layers/react/guide.md': '# React\n',
};

const guides = ({ directory, foundation }: Setup) =>
  Effect.result(writeGuides(directory, { foundation, version: '0.3.0', packagePins: {} }));

// The guides go to `out/` inside a temporary folder, so a test can also place `out` itself.
const inFolder = Effect.fn('inFolder')(function* <Value>(
  files: Readonly<Record<string, string>>,
  step: Step<Value>,
) {
  const root = yield* writeProject(files);
  const foundation = yield* writeProject(foundationFiles);

  return yield* step({ directory: join(root, 'out'), foundation });
});

// Runs guides once after the preparation, and returns its refusal and the folder before and after.
const refusedRun = (files: Readonly<Record<string, string>>, prepare: Step<unknown>) =>
  inFolder(files, (setup) =>
    Effect.gen(function* () {
      yield* prepare(setup);

      const before = yield* snapshot(dirname(setup.directory));
      const found = refusalOf(yield* guides(setup));
      const after = yield* snapshot(dirname(setup.directory));

      return { found, before, after, directory: setup.directory };
    }),
  );

it.effect('writeGuides writes every guide and a record that matches them', () =>
  Effect.gen(function* () {
    const files = yield* inFolder({}, (setup) =>
      Effect.andThen(guides(setup), () => snapshot(setup.directory)),
    );

    expect(Object.keys(files)).toEqual([
      '.sync-record.toml',
      'languages/typescript/guide.md',
      'layers/effect/guide.md',
      'layers/react/guide.md',
      'shared/adr/0013-document-decisions.md',
      'shared/adr/README.md',
      'shared/coding.md',
      'shared/compatibility.md',
      'shared/documentation.md',
      'shared/ratchet.md',
      'shared/rules.md',
      'shared/structure.md',
      'shared/stylesheet.md',
      'shared/testing.md',
      'shared/verification.md',
    ]);

    expect(files['.sync-record.toml']).toContain('"layers/react/guide.md" = "');
    expect(files['.sync-record.toml']).not.toContain('agents');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live('writeGuides run twice writes no file the second time', () =>
  Effect.gen(function* () {
    const result = yield* inFolder({}, (setup) =>
      Effect.gen(function* () {
        const firstRun = yield* guides(setup);

        const before = yield* snapshot(setup.directory);

        yield* Effect.sleep('20 millis');

        const secondRun = yield* guides(setup);
        const after = yield* snapshot(setup.directory);

        return { firstRun, secondRun, before, after };
      }),
    );

    expect(Result.isSuccess(result.firstRun)).toBe(true);
    expect(Result.isSuccess(result.secondRun)).toBe(true);
    expect(result.after).toEqual(result.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'writeGuides removes a dropped guide and stale staging, and leaves other files alone',
  () =>
    Effect.gen(function* () {
      const files = yield* inFolder({}, (setup) =>
        Effect.gen(function* () {
          yield* guides(setup);
          yield* writeText(setup.directory, 'notes.md', 'mine');
          yield* writeText(setup.directory, 'layers/effect/.stomme-staging.7.0.guide.md', 'half');
          yield* removeFolder(setup.foundation, 'layers/react');
          yield* guides(setup);

          const after = yield* snapshot(setup.directory);

          return Object.keys(after);
        }),
      );

      expect(files).toContain('notes.md');
      expect(files).not.toContain('layers/react/guide.md');
      expect(files).not.toContain('layers/effect/.stomme-staging.7.0.guide.md');
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('writeGuides keeps an owned guide whose name matches a staging file', () =>
  Effect.gen(function* () {
    const key = 'shared/.stomme-staging.1.1.x.md';

    const result = yield* inFolder({}, (setup) =>
      Effect.gen(function* () {
        yield* writeText(setup.foundation, key, '# Guide\n');

        const first = yield* guides(setup);
        const second = yield* guides(setup);
        const exists = yield* fileExists(setup.directory, key);

        return { first, second, exists };
      }),
    );

    expect(Result.isSuccess(result.first)).toBe(true);
    expect(Result.isSuccess(result.second)).toBe(true);
    expect(result.exists).toBe(true);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('writeGuides refuses an edited guide and changes nothing', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun({}, (setup) =>
      Effect.gen(function* () {
        yield* guides(setup);
        yield* writeText(setup.directory, 'shared/rules.md', 'edited');
        yield* writeText(setup.foundation, 'shared/coding.md', '# Coding\n\nNew. [r](rules.md)\n');
      }),
    );

    expect(run.found).toEqual({ reason: 'edited', path: 'shared/rules.md' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('writeGuides refuses an edited guide the release dropped', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun({}, (setup) =>
      Effect.gen(function* () {
        yield* guides(setup);
        yield* writeText(setup.directory, 'layers/react/guide.md', 'edited');
        yield* removeFolder(setup.foundation, 'layers/react');
      }),
    );

    expect(run.found).toEqual({ reason: 'edited', path: 'layers/react/guide.md' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('writeGuides refuses an unrecorded file in the place of a guide', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun({ 'out/shared/rules.md': 'mine' }, () => Effect.void);

    expect(run.found).toEqual({ reason: 'edited', path: 'shared/rules.md' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('writeGuides refuses a malformed record and changes nothing', () =>
  Effect.gen(function* () {
    const files = { 'out/.sync-record.toml': 'schema = 2\nversion = 2\n' };
    const run = yield* refusedRun(files, () => Effect.void);

    expect(run.found).toEqual({ reason: 'malformed-record', path: '.sync-record.toml' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('writeGuides refuses a file as the directory and names the directory', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun({ out: 'file' }, () => Effect.void);

    expect(run.found).toEqual({ reason: 'not-a-directory', path: run.directory });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('writeGuides refuses a symbolic link as the output directory', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun({ 'elsewhere/keep': '' }, (setup) =>
      linkTo(dirname(setup.directory), 'elsewhere', 'out'),
    );

    expect(run.found).toEqual({ reason: 'symbolic-link', path: run.directory });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('writeGuides refuses a symbolic link as a folder inside the directory', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun({ 'out/keep': '', 'elsewhere/keep': '' }, (setup) =>
      linkTo(dirname(setup.directory), 'elsewhere', 'out/shared'),
    );

    expect(run.found).toEqual({ reason: 'symbolic-link', path: 'shared' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const projectFiles = {
  'stomme.toml': 'schema = 1\nfull_check = ["pnpm", "run", "check"]\nlayers = ["effect"]\n',
  'AGENTS.md': '# Project\n\nOwn text.\n',
  'docs/adr/README.md': '# Project ADRs\n',
};

const sampleHash = 'a'.repeat(64);

it.effect(
  'writeGuides refuses a folder synced by stomme sync and leaves every file unchanged',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject(projectFiles);
      const foundation = yield* writeProject(foundationFiles);
      const release = { foundation, version: '0.3.0', packagePins: {} };

      yield* syncProject(root, release);

      const directory = join(root, 'docs/stomme');
      const before = yield* snapshot(root);
      const found = refusalOf(yield* Effect.result(writeGuides(directory, release)));
      const after = yield* snapshot(root);

      expect(found).toEqual({ reason: 'project-synced-folder', path: directory });
      expect(after).toEqual(before);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  {
    name: 'a record with a managed block hash',
    record: `schema = 2\nversion = "0.3.0"\nagents = "${sampleHash}"\n`,
  },
  {
    name: 'a record with the generated OCR rule manifest',
    record: `schema = 2\nversion = "0.3.0"\n\n[files]\n"ocr-rules.json" = "${sampleHash}"\n`,
  },
  {
    name: 'a record with a generated OCR rule text',
    record: `schema = 2\nversion = "0.3.0"\n\n[files]\n"ocr-rules/typescript.md" = "${sampleHash}"\n`,
  },
])('writeGuides refuses $name and changes nothing', ({ record }) =>
  Effect.gen(function* () {
    const run = yield* refusedRun({ 'out/.sync-record.toml': record }, () => Effect.void);

    expect(run.found).toEqual({ reason: 'project-synced-folder', path: run.directory });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'docs/stomme before the first sync', target: 'docs/stomme' },
  { name: 'a subfolder inside docs/stomme', target: 'docs/stomme/bundle' },
])('writeGuides refuses $name in a stomme project and changes nothing', ({ target }) =>
  Effect.gen(function* () {
    const root = yield* writeProject(projectFiles);
    const foundation = yield* writeProject(foundationFiles);
    const directory = join(root, target);
    const release = { foundation, version: '0.3.0', packagePins: {} };

    const before = yield* snapshot(root);
    const found = refusalOf(yield* Effect.result(writeGuides(directory, release)));
    const after = yield* snapshot(root);

    expect(found).toEqual({ reason: 'project-synced-folder', path: directory });
    expect(after).toEqual(before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'writeGuides refuses a missing subfolder reached through a symlink into docs/stomme and changes nothing',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject(projectFiles);
      const foundation = yield* writeProject(foundationFiles);
      const release = { foundation, version: '0.3.0', packagePins: {} };

      yield* syncProject(root, release);
      yield* linkTo(root, 'docs/stomme', 'shortcut');

      const directory = join(root, 'shortcut/bundle');
      const before = yield* snapshot(root);
      const found = refusalOf(yield* Effect.result(writeGuides(directory, release)));
      const after = yield* snapshot(root);

      expect(found).toEqual({ reason: 'project-synced-folder', path: directory });
      expect(after).toEqual(before);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'writeGuides refuses a raw parent traversal after a missing folder that reaches docs/stomme through a symlink',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject(projectFiles);
      const foundation = yield* writeProject(foundationFiles);
      const release = { foundation, version: '0.3.0', packagePins: {} };

      yield* syncProject(root, release);
      yield* linkTo(root, 'docs/stomme', 'shortcut');

      const directory = pathFrom(root, 'missing/../shortcut/bundle');
      const before = yield* snapshot(root);
      const found = refusalOf(yield* Effect.result(writeGuides(directory, release)));
      const after = yield* snapshot(root);

      expect(found).toEqual({ reason: 'project-synced-folder', path: directory });
      expect(after).toEqual(before);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'writeGuides refuses a raw parent traversal after a missing folder that lands on a symbolic link',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({ 'elsewhere/keep': 'Keep.\n' });
      const foundation = yield* writeProject(foundationFiles);
      const release = { foundation, version: '0.3.0', packagePins: {} };

      yield* linkTo(root, 'elsewhere', 'shortcut');

      const directory = pathFrom(root, 'missing/../shortcut');
      const before = yield* snapshot(root);
      const found = refusalOf(yield* Effect.result(writeGuides(directory, release)));
      const after = yield* snapshot(root);

      expect(found).toEqual({ reason: 'symbolic-link', path: directory });
      expect(after).toEqual(before);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'writeGuides refuses a missing subfolder under a differently cased Docs/Stomme on a case-insensitive filesystem',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({
        'stomme.toml': projectFiles['stomme.toml'],
        'Docs/Stomme/keep': 'keep\n',
      });

      const foundation = yield* writeProject(foundationFiles);
      const release = { foundation, version: '0.3.0', packagePins: {} };
      const directory = join(root, 'Docs/Stomme/bundle');

      const caseMap = new Map([
        [join(root, 'docs'), join(root, 'Docs')],
        [join(root, 'docs/stomme'), join(root, 'Docs/Stomme')],
        [join(root, 'Docs/stomme'), join(root, 'Docs/Stomme')],
      ]);

      const mapPath = (path: string) => caseMap.get(path) ?? path;

      const caseInsensitive = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
        ...fileSystem,
        stat: (path) => fileSystem.stat(mapPath(path)),
        realPath: (path) => fileSystem.realPath(mapPath(path)),
      });

      const before = yield* snapshot(root);

      const outcome = yield* Effect.updateService(
        Effect.result(writeGuides(directory, release)),
        FileSystem.FileSystem,
        caseInsensitive,
      );

      const after = yield* snapshot(root);

      expect(refusalOf(outcome)).toEqual({ reason: 'project-synced-folder', path: directory });
      expect(after).toEqual(before);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  {
    name: 'a dangling symbolic link',
    files: {} satisfies Record<string, string>,
    prepare: (root: string) => linkTo(root, 'missing-target', 'stomme.toml'),
  },
  {
    name: 'a directory',
    files: { 'stomme.toml/keep': '' } satisfies Record<string, string>,
    prepare: () => Effect.void,
  },
])('writeGuides refuses docs/stomme when stomme.toml is $name', ({ files, prepare }) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject(files);

    yield* prepare(root);

    const foundation = yield* writeProject(foundationFiles);
    const release = { foundation, version: '0.3.0', packagePins: {} };
    const directory = join(root, 'docs/stomme');
    const entriesBefore = yield* fileSystem.readDirectory(root);
    const found = refusalOf(yield* Effect.result(writeGuides(directory, release)));
    const entriesAfter = yield* fileSystem.readDirectory(root);
    const docsExists = yield* fileExists(root, 'docs');

    expect(found).toEqual({ reason: 'project-synced-folder', path: directory });
    expect(entriesAfter).toEqual(entriesBefore);
    expect(docsExists).toBe(false);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'writeGuides refuses a subfolder inside a synced folder even when stomme.toml is absent',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({
        'docs/stomme/.sync-record.toml': `schema = 2\nversion = "0.3.0"\nagents = "${sampleHash}"\n`,
      });

      const foundation = yield* writeProject(foundationFiles);
      const release = { foundation, version: '0.3.0', packagePins: {} };
      const directory = join(root, 'docs/stomme/bundle');

      const before = yield* snapshot(root);
      const found = refusalOf(yield* Effect.result(writeGuides(directory, release)));
      const after = yield* snapshot(root);

      expect(found).toEqual({ reason: 'project-synced-folder', path: directory });
      expect(after).toEqual(before);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('writeGuides writes and refreshes a separate bundle folder inside a synced project', () =>
  Effect.gen(function* () {
    const root = yield* writeProject(projectFiles);
    const foundation = yield* writeProject(foundationFiles);
    const release = { foundation, version: '0.3.0', packagePins: {} };

    yield* syncProject(root, release);

    const syncedBefore = yield* snapshot(join(root, 'docs/stomme'));
    const bundle = join(root, 'vendor/guides');
    const first = yield* Effect.result(writeGuides(bundle, release));

    yield* writeText(foundation, 'shared/rules.md', '# Rules\n\nUpdated.\n');

    const second = yield* Effect.result(writeGuides(bundle, release));
    const syncedAfter = yield* snapshot(join(root, 'docs/stomme'));
    const bundleFiles = yield* snapshot(bundle);

    expect(Result.isSuccess(first)).toBe(true);
    expect(Result.isSuccess(second)).toBe(true);
    expect(syncedAfter).toEqual(syncedBefore);
    expect(bundleFiles['shared/rules.md']).toContain('Updated.');
  }).pipe(Effect.provide(NodeServices.layer)),
);
