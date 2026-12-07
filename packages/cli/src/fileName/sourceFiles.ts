import { posix } from 'node:path';

import { Effect, FileSystem, Predicate } from 'effect';
import type { PlatformError } from 'effect';

import { entryKind } from '../pathKind.ts';

const typeScriptName = /^[^.]+\.tsx?$/u;

// The part of a file name before its first dot.
export const stemOf = (path: string): string => posix.basename(path).split('.')[0] ?? '';

export const isInTestsFolder = (path: string): boolean => path.split('/').includes('tests');

// A production file has one dot, so tests, fixtures, test support and config files are left out.
export const isProduction = (path: string): boolean =>
  typeScriptName.test(posix.basename(path)) && !isInTestsFolder(path);

// Folders that hold dependencies, build output or test data, never a project's own source.
const skippedFolders = new Set(['node_modules', 'dist', 'fixtures']);

const isSkipped = (name: string): boolean => name.startsWith('.') || skippedFolders.has(name);

const isPermissionDenied = ({ reason }: PlatformError.PlatformError): boolean =>
  Predicate.isTagged(reason, 'PermissionDenied');

// A folder below the root that the user cannot read or search holds no source this check could
// read, such as a database volume another user owns, so the walk leaves it out.
const readFolder = (root: string, folder: string) => {
  const names = FileSystem.FileSystem.use((fileSystem) =>
    fileSystem.readDirectory(posix.join(root, folder)),
  );

  return folder === ''
    ? names
    : names.pipe(Effect.catchIf(isPermissionDenied, () => Effect.succeed<string[]>([])));
};

// Lists every file under the root without following links. Paths are relative to the root and
// use `/`.
export const readSourceFiles = Effect.fn('readSourceFiles')(function* (
  root: string,
): Effect.fn.Return<string[], PlatformError.PlatformError, FileSystem.FileSystem> {
  const files: string[] = [];
  const pending = [''];

  for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
    const names = yield* readFolder(root, folder);

    for (const name of names) {
      const path = folder === '' ? name : `${folder}/${name}`;

      const kind = yield* entryKind(posix.join(root, path)).pipe(
        Effect.catchIf(isPermissionDenied, () => Effect.succeed('other' as const)),
      );

      if (kind === 'file') {
        files.push(path);
      }

      if (kind === 'directory' && !isSkipped(name)) {
        pending.push(path);
      }
    }
  }

  return files.toSorted();
});
