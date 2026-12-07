import { dirname, join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, Result } from 'effect';
import type { FileSystem } from 'effect';

import {
  fileExists,
  linkTo,
  refusalOf,
  removeFolder,
  snapshot,
  writeText,
} from '../../tests/fileTree.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { writeGuides } from './guides.ts';

interface Setup {
  readonly directory: string;
  readonly foundation: string;
}

type Step<Value> = (setup: Setup) => Effect.Effect<Value, unknown, FileSystem.FileSystem>;

const foundationFiles = {
  'shared/coding.md': '# Coding\n\nSee [the rules](rules.md).\n',
  'shared/rules.md': '# Rules\n',
  'languages/typescript/guide.md': '# TypeScript\n',
  'layers/pi/guide.md': '# Pi\n',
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
      'layers/pi/guide.md',
      'layers/react/guide.md',
      'shared/coding.md',
      'shared/rules.md',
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
          yield* writeText(setup.directory, 'layers/pi/.stomme-staging.7.0.guide.md', 'half');
          yield* removeFolder(setup.foundation, 'layers/react');
          yield* guides(setup);

          const after = yield* snapshot(setup.directory);

          return Object.keys(after);
        }),
      );

      expect(files).toContain('notes.md');
      expect(files).not.toContain('layers/react/guide.md');
      expect(files).not.toContain('layers/pi/.stomme-staging.7.0.guide.md');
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
