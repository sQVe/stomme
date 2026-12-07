import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, PlatformError } from 'effect';

import { writeProject } from '../tests/writeProject.ts';
import { isSymbolicLink, pathKind, resolvesInside } from './pathKind.ts';

const denied = (method: string) =>
  PlatformError.systemError({ _tag: 'PermissionDenied', module: 'FileSystem', method });

// Links `link` to `target`, both inside a project that holds `inside/file.txt` and `outside.txt`.
const withLink = Effect.fn('withLink')(function* <Value>(
  link: string,
  target: string,
  use: (root: string) => Effect.Effect<Value, PlatformError.PlatformError, FileSystem.FileSystem>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* writeProject({ 'inside/file.txt': '', 'outside.txt': '' });

  yield* fileSystem.symlink(join(root, target), join(root, link));

  return yield* use(root);
});

it.effect('pathKind tells a file, a directory, and a missing path apart', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'folder/file.txt': '' });
    const paths = ['folder/file.txt', 'folder', 'gone', 'folder/file.txt/child'];

    const kinds = yield* Effect.all(paths.map((path) => pathKind(join(root, path))));

    expect(kinds).toEqual(['file', 'directory', 'missing', 'missing']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('pathKind follows a link to a directory', () =>
  Effect.gen(function* () {
    const kind = yield* withLink('link', 'inside', (root) => pathKind(join(root, 'link')));

    expect(kind).toBe('directory');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('isSymbolicLink is true for a link, also one whose target is gone', () =>
  Effect.gen(function* () {
    const links = yield* withLink('link', 'gone', (root) => isSymbolicLink(join(root, 'link')));

    expect(links).toBe(true);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('isSymbolicLink is false for a file, a directory, and a missing path', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'folder/file.txt': '' });
    const paths = ['folder/file.txt', 'folder', 'gone'];

    const links = yield* Effect.all(paths.map((path) => isSymbolicLink(join(root, path))));

    expect(links).toEqual([false, false, false]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('isSymbolicLink fails with the platform error when the path cannot be read', () =>
  Effect.gen(function* () {
    const error = denied('readLink');

    const denyingRead = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
      ...fileSystem,
      readLink: () => Effect.fail(error),
    });

    const failure = yield* Effect.flip(
      Effect.updateService(isSymbolicLink('any'), FileSystem.FileSystem, denyingRead),
    );

    expect(failure).toBe(error);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'isSymbolicLink fails with the platform error when reading the link hits an I/O error',
  () =>
    Effect.gen(function* () {
      const error = PlatformError.systemError({
        _tag: 'Unknown',
        module: 'FileSystem',
        method: 'readLink',
        pathOrDescriptor: 'any',
        syscall: 'readlink',
        cause: Object.assign(new Error('I/O error'), { code: 'EIO' }),
      });

      const failingRead = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
        ...fileSystem,
        readLink: () => Effect.fail(error),
      });

      const failure = yield* Effect.flip(
        Effect.updateService(isSymbolicLink('any'), FileSystem.FileSystem, failingRead),
      );

      expect(failure).toBe(error);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'a file in the folder', path: 'inside/file.txt', expected: true },
  { name: 'the folder itself', path: 'inside', expected: true },
  { name: 'a file beside the folder', path: 'outside.txt', expected: false },
  { name: 'a link in the folder to a file outside it', path: 'inside/link', expected: false },
])('resolvesInside is $expected for $name', ({ path, expected }) =>
  Effect.gen(function* () {
    const inside = yield* withLink('inside/link', 'outside.txt', (root) =>
      resolvesInside(join(root, path), join(root, 'inside')),
    );

    expect(inside).toBe(expected);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('resolvesInside is false for a folder whose name starts with the folder name', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'docs/a.md': '', 'docs-old/b.md': '' });

    const inside = yield* resolvesInside(join(root, 'docs-old/b.md'), join(root, 'docs'));

    expect(inside).toBe(false);
  }).pipe(Effect.provide(NodeServices.layer)),
);
