import { isAbsolute, parse, sep } from 'node:path';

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
export const pathKind = Effect.fn('pathKind')(
  function* (
    path: string,
  ): Effect.fn.Return<PathKind, PlatformError.PlatformError, FileSystem.FileSystem> {
    const fileSystem = yield* FileSystem.FileSystem;
    const info = yield* fileSystem.stat(path);

    if (info.type === 'File') {
      return 'file';
    }

    return info.type === 'Directory' ? 'directory' : 'other';
  },
  Effect.catchIf(isMissingPath, () => Effect.succeed('missing' as const)),
);

const pathSeparator = sep === '\\' ? /[/\\]/u : /\//u;

// Trailing separators and dot parts make readLink follow the final entry.
const linkEntryPath = (path: string) => {
  const { root } = parse(path);
  const parts = path.slice(root.length).split(pathSeparator);
  let end = path.length;

  for (const part of parts.toReversed()) {
    if (part !== '' && part !== '.') {
      break;
    }

    end -= part.length + 1;
  }

  const entry = path.slice(0, Math.max(root.length, end));

  return entry === '' ? path : entry;
};

export const isSymbolicLink = Effect.fn('isSymbolicLink')(
  function* (
    path: string,
  ): Effect.fn.Return<boolean, PlatformError.PlatformError, FileSystem.FileSystem> {
    const fileSystem = yield* FileSystem.FileSystem;
    const entry = linkEntryPath(path);

    yield* fileSystem.readLink(entry);

    return true;
  },
  Effect.catchIf(isNotALink, () => Effect.succeed(false)),
);

// Names a symbolic link without following it.
export const entryKind = (
  path: string,
): Effect.Effect<PathKind | 'link', PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    if (yield* isSymbolicLink(path)) {
      return 'link' as const;
    }

    return yield* pathKind(path);
  });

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

// Keep parent parts so the file system can follow links before it resolves them.
export const pathFrom = (base: string, path: string): string => {
  if (isAbsolute(path)) {
    return path;
  }

  const separator = base.endsWith(sep) ? '' : sep;

  return `${base}${separator}${path}`;
};
