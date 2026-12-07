import { posix } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { entryKind } from '../pathKind.ts';

// Paths are relative to the project root and use `/`.
export interface SourceTree {
  readonly files: readonly string[];
  readonly folders: readonly string[];
}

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

// Lists every file and folder under the root without following links.
export const readSourceTree = Effect.fn('readSourceTree')(function* (
  root: string,
): Effect.fn.Return<SourceTree, PlatformError.PlatformError, FileSystem.FileSystem> {
  const fileSystem = yield* FileSystem.FileSystem;
  const files: string[] = [];
  const folders: string[] = [];
  const pending = [''];

  for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
    const names = yield* fileSystem.readDirectory(posix.join(root, folder));

    for (const name of names) {
      const path = folder === '' ? name : `${folder}/${name}`;
      const kind = yield* entryKind(posix.join(root, path));

      if (kind === 'file') {
        files.push(path);
      }

      if (kind === 'directory' && !isSkipped(name)) {
        folders.push(path);
        pending.push(path);
      }
    }
  }

  return { files: files.toSorted(), folders: folders.toSorted() };
});
