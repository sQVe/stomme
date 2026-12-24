import { posix } from 'node:path';

import { Effect, FileSystem, Predicate } from 'effect';
import type { PlatformError } from 'effect';

import { entryKind } from '../pathKind.ts';

const typeScriptName = /^[^.]+\.(?:ts|tsx|mts|cts)$/u;

const typeScriptFile = /\.(?:ts|tsx|mts|cts)$/u;

const declarationFile = /\.d\.(?:ts|mts|cts)$/u;

// A TypeScript source, so not a declaration file.
export const isTypeScript = (path: string): boolean =>
  typeScriptFile.test(path) && !declarationFile.test(path);

// The part of a file name before its first dot.
export const stemOf = (path: string): string => posix.basename(path).split('.')[0] ?? '';

export const isInTestsFolder = (path: string): boolean => path.split('/').includes('tests');

// A production file has one dot, so tests, fixtures, test support and config files are left out.
export const isProduction = (path: string): boolean =>
  typeScriptName.test(posix.basename(path)) && !isInTestsFolder(path);

// Folders that hold dependencies, build output, test data or starter templates, never a project's
// own source.
const skippedFolders = new Set([
  'node_modules',
  'vendor',
  'target',
  'dist',
  'fixtures',
  'skeleton',
]);

const isSkippedFolder = (name: string): boolean => name.startsWith('.') || skippedFolders.has(name);

// Whether the walk below leaves the file out.
export const isInSkippedFolder = (path: string): boolean =>
  posix
    .dirname(path)
    .split('/')
    .some((name) => name !== '.' && isSkippedFolder(name));

// A folder below the root that the user cannot read or search holds no source this check could
// read, such as a database volume another user owns. A folder that another process removes during
// the walk holds none either. The walk leaves both out, but fails when the root itself fails.
export const isSkippedError = ({ reason }: PlatformError.PlatformError): boolean =>
  Predicate.isTagged(reason, 'PermissionDenied') || Predicate.isTagged(reason, 'NotFound');

const belowRoot = <A, R>(
  folder: string,
  effect: Effect.Effect<A, PlatformError.PlatformError, R>,
  fallback: A,
): Effect.Effect<A, PlatformError.PlatformError, R> =>
  folder === ''
    ? effect
    : effect.pipe(Effect.catchIf(isSkippedError, () => Effect.succeed(fallback)));

const readFolder = (root: string, folder: string) => {
  const names = FileSystem.FileSystem.use((fileSystem) =>
    fileSystem.readDirectory(posix.join(root, folder)),
  );

  return belowRoot(folder, names, []);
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

      const kind = yield* belowRoot(folder, entryKind(posix.join(root, path)), 'other' as const);

      if (kind === 'file') {
        files.push(path);
      }

      if (kind === 'directory' && !isSkippedFolder(name)) {
        pending.push(path);
      }
    }
  }

  return files.toSorted();
});
