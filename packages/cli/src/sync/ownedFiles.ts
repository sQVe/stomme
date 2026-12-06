import { basename, dirname, join } from 'node:path';

import { Effect, FileSystem, Predicate } from 'effect';
import type { PlatformError } from 'effect';

import { decodeUtf8 } from '../decodeUtf8.ts';
import { isSymbolicLink, pathFrom, pathKind } from '../pathKind.ts';
import type { PathKind } from '../pathKind.ts';
import type { SyncedFile } from './syncedLinks.ts';
import { contentHash, parseRecord } from './syncRecord.ts';
import type { SyncRecord } from './syncRecord.ts';
import { refuse } from './syncRefusal.ts';
import type { SyncRefusal } from './syncRefusal.ts';
import { classifyContent } from './syncState.ts';

export interface OwnedPlan {
  readonly writes: readonly SyncedFile[];
  readonly deletes: readonly string[];
  readonly hashes: Readonly<Record<string, string>>;
}

export interface FolderEntry {
  readonly path: string;
  readonly kind: 'file' | 'link' | 'other';
}

const stagingPrefix = '.stomme-staging.';
const stagingAttempts = 16;

// The permission, set-ID and sticky bits a replaced file keeps.
const modeBits = 0o7777;

// `.stomme-staging.<process>.<attempt>.<name>`, the only names a run may remove as stale.
const stagingName = /^\.stomme-staging\.\d+\.\d+\..+$/u;

export const isStagingName = (name: string): boolean => stagingName.test(name);

// Unlike `pathKind`, names a symbolic link as a link instead of following it.
export const entryKind = (
  path: string,
): Effect.Effect<PathKind | 'link', PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    if (yield* isSymbolicLink(path)) {
      return 'link' as const;
    }

    return yield* pathKind(path);
  });

// Every entry below the folder that is not a folder, as paths relative to the base. A link is
// listed and not followed.
export const entriesBelow = (
  base: string,
  folder: string,
): Effect.Effect<FolderEntry[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const entries: FolderEntry[] = [];
    const folders = [folder];

    for (let next = folders.pop(); next !== undefined; next = folders.pop()) {
      const names = yield* fileSystem.readDirectory(join(base, next));

      for (const name of names) {
        const path = `${next}/${name}`;
        const kind = yield* entryKind(join(base, path));

        if (kind === 'directory') {
          folders.push(path);
        } else if (kind !== 'missing') {
          entries.push({ path, kind });
        }
      }
    }

    return entries;
  });

// A link in the path could send a write outside the folder sync owns.
export const checkParents = (
  base: string,
  relativePath: string,
): Effect.Effect<void, SyncRefusal | PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const parts = relativePath.split('/').slice(0, -1);

    for (const [index] of parts.entries()) {
      const folder = parts.slice(0, index + 1).join('/');
      const kind = yield* entryKind(pathFrom(base, folder));

      if (kind === 'link') {
        yield* refuse({ reason: 'symbolic-link', path: folder });
      }

      if (kind === 'file' || kind === 'other') {
        yield* refuse({ reason: 'not-a-folder', path: folder });
      }
    }
  });

const readExisting = (
  base: string,
  relativePath: string,
): Effect.Effect<
  Uint8Array | undefined,
  SyncRefusal | PlatformError.PlatformError,
  FileSystem.FileSystem
> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const kind = yield* entryKind(pathFrom(base, relativePath));

    if (kind === 'missing') {
      return undefined;
    }

    if (kind === 'link') {
      return yield* refuse({ reason: 'symbolic-link', path: relativePath });
    }

    if (kind !== 'file') {
      return yield* refuse({ reason: 'not-a-file', path: relativePath });
    }

    return yield* fileSystem.readFile(pathFrom(base, relativePath));
  });

export const readExistingText = (
  base: string,
  path: string,
): Effect.Effect<
  { prefix: string; text: string } | undefined,
  SyncRefusal | PlatformError.PlatformError,
  FileSystem.FileSystem
> =>
  Effect.gen(function* () {
    const bytes = yield* readExisting(base, path);

    if (bytes === undefined) {
      return undefined;
    }

    const text = decodeUtf8(bytes, { preserveByteOrderMark: true });

    if (text === undefined) {
      return yield* refuse({ reason: 'not-text', path });
    }

    const prefix = text.startsWith('\uFEFF') ? '\uFEFF' : '';

    return { prefix, text: text.slice(prefix.length) };
  });

export const readRecordAt = (
  base: string,
  relativePath: string,
): Effect.Effect<
  SyncRecord | undefined,
  SyncRefusal | PlatformError.PlatformError,
  FileSystem.FileSystem
> =>
  Effect.gen(function* () {
    yield* checkParents(base, relativePath);

    const file = yield* Effect.catchTag(
      readExistingText(base, relativePath),
      'SyncRefusal',
      ({ refusal }) => {
        const problem =
          refusal.reason === 'not-text' ? 'is not valid UTF-8' : 'is not a regular file';

        return refuse({ reason: 'malformed-record', path: relativePath, problem });
      },
    );

    if (file === undefined) {
      return undefined;
    }

    const parsed = parseRecord(file.text);

    if (parsed.kind === 'malformed') {
      return yield* refuse({
        reason: 'malformed-record',
        path: relativePath,
        problem: parsed.reason,
      });
    }

    return parsed.record;
  });

const sameBytes = (bytes: Uint8Array, text: string) =>
  Buffer.from(bytes).equals(Buffer.from(text, 'utf8'));

// A file is replaced or removed only when its bytes still match the record, so an edit is never
// lost. A file that already holds the new text needs no record.
export const planOwned = (
  base: string,
  prefix: string,
  files: readonly SyncedFile[],
  record: SyncRecord | undefined,
): Effect.Effect<OwnedPlan, SyncRefusal | PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const recorded = record?.files ?? {};
    const writes: SyncedFile[] = [];
    const deletes: string[] = [];
    const hashes: Record<string, string> = {};

    for (const file of files) {
      const path = join(prefix, file.key);

      yield* checkParents(base, path);

      const existing = yield* readExisting(base, path);

      const expected = contentHash(file.content);

      hashes[file.key] = expected;

      if (existing === undefined) {
        writes.push(file);

        continue;
      }

      const state = classifyContent(contentHash(existing), expected, recorded[file.key]);

      if (state === 'synced') {
        continue;
      }

      if (state !== 'stale') {
        return yield* refuse({ reason: 'edited', path });
      }

      writes.push(file);
    }

    const dropped = Object.keys(recorded).filter((key) => !Object.hasOwn(hashes, key));

    for (const key of dropped) {
      const path = join(prefix, key);

      yield* checkParents(base, path);

      const existing = yield* readExisting(base, path);

      if (existing === undefined) {
        continue;
      }

      const state = classifyContent(contentHash(existing), undefined, recorded[key]);

      if (state !== 'stale') {
        return yield* refuse({ reason: 'edited', path });
      }

      deletes.push(key);
    }

    return { writes, deletes, hashes };
  });

// Staging files in the folder, as paths relative to the base.
export const staleStagingIn = (
  base: string,
  folder: string,
): Effect.Effect<string[], SyncRefusal | PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    if ((yield* entryKind(pathFrom(base, folder))) !== 'directory') {
      return [];
    }

    const names = yield* fileSystem.readDirectory(pathFrom(base, folder));
    const stagingNames = names.filter((name) => isStagingName(name));
    const candidates = stagingNames.map((name) => join(folder, name));
    const kinds = yield* Effect.all(candidates.map((path) => entryKind(pathFrom(base, path))));

    return candidates.filter((_path, index) => kinds[index] === 'file');
  });

const isNotFound = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'NotFound');

const isAlreadyExists = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'AlreadyExists');

export const removeFile = (
  base: string,
  relativePath: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    yield* fileSystem.remove(pathFrom(base, relativePath));
  }).pipe(Effect.catchIf(isNotFound, () => Effect.void));

const createStaging = (target: string, content: string, mode: number | undefined) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    for (let attempt = 0; attempt < stagingAttempts; attempt += 1) {
      const staging = pathFrom(
        dirname(target),
        `${stagingPrefix}${process.pid}.${attempt}.${basename(target)}`,
      );

      const created = yield* fileSystem
        .writeFileString(staging, content, { flag: 'wx', mode })
        .pipe(
          Effect.as(true),
          Effect.catchIf(isAlreadyExists, () => Effect.succeed(false)),
        );

      if (created) {
        return staging;
      }
    }

    return yield* Effect.die(new Error(`every staging name beside ${target} is taken`));
  });

// Writes through a staging file and a rename, so a crash never leaves a half-written file and a
// hard link to the old file keeps the old text. An unchanged file keeps its modification time.
export const writeFile = (
  base: string,
  relativePath: string,
  content: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const target = pathFrom(base, relativePath);
    const kind = yield* pathKind(target);
    const existing = kind === 'file' ? yield* fileSystem.readFile(target) : undefined;

    if (existing !== undefined && sameBytes(existing, content)) {
      return;
    }

    yield* fileSystem.makeDirectory(dirname(target), { recursive: true });

    let mode: number | undefined;

    // Renaming over a read-only file succeeds, so refuse it as an in-place write would.
    if (existing !== undefined) {
      yield* fileSystem.access(target, { writable: true });

      const info = yield* fileSystem.stat(target);

      mode = info.mode & modeBits;
    }

    const staging = yield* createStaging(target, content, mode);

    yield* Effect.gen(function* () {
      if (mode !== undefined) {
        // The umask can clear bits from the creation mode.
        yield* fileSystem.chmod(staging, mode);
      }

      yield* fileSystem.rename(staging, target);
    }).pipe(Effect.onError(() => Effect.ignore(fileSystem.remove(staging))));
  });
