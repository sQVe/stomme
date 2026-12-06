import { sep } from 'node:path';

import { Effect, FileSystem, Predicate } from 'effect';
import type { PlatformError } from 'effect';

export type PathKind = 'directory' | 'file' | 'missing' | 'other';

// The Node layer gives path lookup failures and other errors the same reason tags.
const hasErrorCode = ({ reason }: PlatformError.PlatformError, codes: readonly string[]) => {
  const { cause } = reason;

  return Predicate.hasProperty(cause, 'code') && codes.some((code) => cause.code === code);
};

const pathLookupCodes = ['ENOTDIR', 'ELOOP', 'ENAMETOOLONG'];

const isMissingPath = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'NotFound') || hasErrorCode(error, pathLookupCodes);

// Reading a path that exists but is not a link fails with EINVAL.
const isNotALink = (error: PlatformError.PlatformError) =>
  isMissingPath(error) || hasErrorCode(error, ['EINVAL']);

// Follows symbolic links, so a link to a file is a file.
export const pathKind: (
  path: string,
) => Effect.Effect<PathKind, PlatformError.PlatformError, FileSystem.FileSystem> = Effect.fn(
  'pathKind',
)(
  function* (path: string) {
    const fileSystem = yield* FileSystem.FileSystem;
    const info = yield* fileSystem.stat(path);

    if (info.type === 'File') {
      return 'file' as const;
    }

    return info.type === 'Directory' ? ('directory' as const) : ('other' as const);
  },
  Effect.catchIf(isMissingPath, () => Effect.succeed('missing' as const)),
);

export const isSymbolicLink: (
  path: string,
) => Effect.Effect<boolean, PlatformError.PlatformError, FileSystem.FileSystem> = Effect.fn(
  'isSymbolicLink',
)(
  function* (path: string) {
    const fileSystem = yield* FileSystem.FileSystem;

    yield* fileSystem.readLink(path);

    return true;
  },
  Effect.catchIf(isNotALink, () => Effect.succeed(false)),
);

// Compares the paths after following every symbolic link in them.
export const resolvesInside = Effect.fn('resolvesInside')(function* (
  path: string,
  folder: string,
): Effect.fn.Return<boolean, PlatformError.PlatformError, FileSystem.FileSystem> {
  const fileSystem = yield* FileSystem.FileSystem;
  const resolvedFolder = yield* fileSystem.realPath(folder);
  const resolvedPath = yield* fileSystem.realPath(path);

  return resolvedPath === resolvedFolder || resolvedPath.startsWith(`${resolvedFolder}${sep}`);
});
