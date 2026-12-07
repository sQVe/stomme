import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { writeProject } from '../../tests/writeProject.ts';
import { readSourceFiles } from './sourceFiles.ts';

it.effect('readSourceFiles lists files, skipping folders no source lives in', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({
      'src/horse/horse.ts': '',
      'src/horse/run.sh': '',
      'src/.cache/a.ts': '',
      'node_modules/pkg/pkgThing.ts': '',
      'packages/cli/dist/foundation/a.ts': '',
      'tests/fixtures/rules/a/index.ts': '',
    });

    const files = yield* readSourceFiles(root);

    expect(files).toEqual(['src/horse/horse.ts', 'src/horse/run.sh']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readSourceFiles does not follow a linked folder', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({ 'src/horse/horseSaddle.ts': '' });

    yield* fileSystem.symlink(join(root, 'src/horse'), join(root, 'src/linked'));

    const files = yield* readSourceFiles(root);

    expect(files).toEqual(['src/horse/horseSaddle.ts']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readSourceFiles skips a folder it cannot read', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({ 'src/horse/horse.ts': '', 'data/locked/a.ts': '' });

    yield* fileSystem.chmod(join(root, 'data/locked'), 0o000);

    const files = yield* readSourceFiles(root).pipe(
      Effect.ensuring(Effect.orDie(fileSystem.chmod(join(root, 'data/locked'), 0o755))),
    );

    expect(files).toEqual(['src/horse/horse.ts']);
  }).pipe(Effect.provide(NodeServices.layer)),
);
