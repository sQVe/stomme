import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, PlatformError, Predicate } from 'effect';

import { writeProject } from '../../tests/writeProject.ts';
import { readSourceFiles } from './sourceFiles.ts';

type FailedMethod = 'readDirectory' | 'readLink';

type FailureTag = 'PermissionDenied' | 'NotFound';

it.effect('readSourceFiles lists files, skipping folders no source lives in', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({
      'src/horse/horse.ts': '',
      'src/horse/run.sh': '',
      'src/.cache/a.ts': '',
      'node_modules/pkg/pkgThing.ts': '',
      'packages/cli/dist/foundation/a.ts': '',
      'tests/fixtures/rules/a/index.ts': '',
      'foundation/layers/react/skeleton/files/src/App.tsx': '',
      'vendor/library/utils.ts': '',
      'target/debug/build.ts': '',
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

const systemError = (tag: FailureTag, method: FailedMethod, path: string) =>
  PlatformError.systemError({
    _tag: tag,
    module: 'FileSystem',
    method,
    pathOrDescriptor: path,
  });

// Fails one file system call for a folder named `locked` or the entries inside it, the way a
// folder without read or search permission does, or one another process removes during the walk.
const failingLocked =
  (method: FailedMethod, tag: FailureTag) =>
  (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
    ...fileSystem,
    readDirectory: (path, options) =>
      method === 'readDirectory' && path.endsWith('locked')
        ? Effect.fail(systemError(tag, method, path))
        : fileSystem.readDirectory(path, options),
    readLink: (path) =>
      method === 'readLink' && path.includes('/locked/')
        ? Effect.fail(systemError(tag, method, path))
        : fileSystem.readLink(path),
  });

it.effect.each([
  { method: 'readDirectory', tag: 'PermissionDenied' },
  { method: 'readLink', tag: 'PermissionDenied' },
  { method: 'readDirectory', tag: 'NotFound' },
] as const)('readSourceFiles skips a folder when $method fails with $tag', ({ method, tag }) =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'src/horse/horse.ts': '', 'data/locked/a.ts': '' });

    const files = yield* Effect.updateService(
      readSourceFiles(root),
      FileSystem.FileSystem,
      failingLocked(method, tag),
    );

    expect(files).toEqual(['src/horse/horse.ts']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(['readDirectory', 'readLink'] as const)(
  'readSourceFiles fails when %s is denied on the root',
  (method) =>
    Effect.gen(function* () {
      const parent = yield* writeProject({ 'locked/src/horse.ts': '' });
      const root = join(parent, 'locked');

      const error = yield* Effect.flip(
        Effect.updateService(
          readSourceFiles(root),
          FileSystem.FileSystem,
          failingLocked(method, 'PermissionDenied'),
        ),
      );

      expect(Predicate.isTagged(error.reason, 'PermissionDenied')).toBe(true);
    }).pipe(Effect.provide(NodeServices.layer)),
);
