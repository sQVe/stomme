import { opendir } from 'node:fs/promises';

import { Context, Layer, PlatformError, Predicate, Stream } from 'effect';

export class DirectoryEntries extends Context.Service<
  DirectoryEntries,
  { readonly readNames: (path: string) => Stream.Stream<string, PlatformError.PlatformError> }
>()('stomme/DirectoryEntries') {}

const directoryErrorTags: Readonly<Record<string, PlatformError.SystemErrorTag>> = {
  EACCES: 'PermissionDenied',
  EPERM: 'PermissionDenied',
  ENOENT: 'NotFound',
  ENOTDIR: 'BadResource',
  EISDIR: 'BadResource',
  ELOOP: 'BadResource',
  EBUSY: 'Busy',
};

const directoryError = (path: string, cause: unknown): PlatformError.PlatformError => {
  const code = Predicate.hasProperty(cause, 'code') ? cause.code : undefined;
  const tag = typeof code === 'string' ? directoryErrorTags[code] : undefined;

  return PlatformError.systemError({
    _tag: tag ?? 'Unknown',
    module: 'FileSystem',
    method: 'readDirectory',
    pathOrDescriptor: path,
    cause,
  });
};

const readNames = async function* (path: string) {
  // Avoid reading ahead, even when the caller uses only the first entry.
  const directory = await opendir(path, { bufferSize: 1 });

  for await (const { name } of directory) {
    yield name;
  }
};

export const directoryEntriesLayer = Layer.succeed(DirectoryEntries, {
  readNames: (path) =>
    Stream.fromAsyncIterable(readNames(path), (cause) => directoryError(path, cause)),
});
