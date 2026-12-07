import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { writeProject } from '../../tests/writeProject.ts';
import { readSourceTree } from './sourceTree.ts';

it.effect('readSourceTree lists files and folders, skipping folders no source lives in', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({
      'src/horse/horse.ts': '',
      'src/horse/run.sh': '',
      'src/.cache/a.ts': '',
      'node_modules/pkg/pkgThing.ts': '',
      'packages/cli/dist/foundation/a.ts': '',
      'tests/fixtures/rules/a/index.ts': '',
    });

    const tree = yield* readSourceTree(root);

    expect(tree.files.toSorted()).toEqual(['src/horse/horse.ts', 'src/horse/run.sh']);

    expect(tree.folders.toSorted()).toEqual([
      'packages',
      'packages/cli',
      'src',
      'src/horse',
      'tests',
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readSourceTree does not follow a linked folder', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({ 'src/horse/horseSaddle.ts': '' });

    yield* fileSystem.symlink(join(root, 'src/horse'), join(root, 'src/linked'));

    const tree = yield* readSourceTree(root);

    expect(tree.files).toEqual(['src/horse/horseSaddle.ts']);
  }).pipe(Effect.provide(NodeServices.layer)),
);
