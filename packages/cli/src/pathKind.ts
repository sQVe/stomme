import { sep } from 'node:path';

import { Effect, FileSystem, Predicate } from 'effect';
import type { PlatformError } from 'effect';

export type PathKind = 'directory' | 'file' | 'missing' | 'other';

const isMissingPath = ({ reason }: PlatformError.PlatformError) => {
  if (Predicate.isTagged(reason, 'NotFound')) {
    return true;
  }

  // The Node layer shares reason tags between path lookup failures and other stat errors.
  const { cause } = reason;

  if (!Predicate.hasProperty(cause, 'code')) {
    return false;
  }

  return cause.code === 'ENOTDIR' || cause.code === 'ELOOP' || cause.code === 'ENAMETOOLONG';
};

// Follows symbolic links, so a link to a file is a file.
export const pathKind = (
  path: string,
): Effect.Effect<PathKind, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const info = yield* fileSystem.stat(path);

    if (info.type === 'File') {
      return 'file' as const;
    }

    return info.type === 'Directory' ? ('directory' as const) : ('other' as const);
  }).pipe(Effect.catchIf(isMissingPath, () => Effect.succeed('missing' as const)));

const notALink = () => Effect.succeed(false);

// Reading a link fails for a path that is not one, so only a denied read is an error here.
export const isSymbolicLink = (
  path: string,
): Effect.Effect<boolean, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    yield* fileSystem.readLink(path);

    return true;
  }).pipe(
    Effect.catchReason(
      'PlatformError',
      'PermissionDenied',
      (_reason, error) => Effect.fail(error),
      notALink,
    ),
  );

// Compares the paths after following every symbolic link in them.
export const resolvesInside = (
  path: string,
  folder: string,
): Effect.Effect<boolean, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const resolvedFolder = yield* fileSystem.realPath(folder);
    const resolvedPath = yield* fileSystem.realPath(path);

    return resolvedPath === resolvedFolder || resolvedPath.startsWith(`${resolvedFolder}${sep}`);
  });
