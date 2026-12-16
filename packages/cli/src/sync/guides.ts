import { dirname, isAbsolute, join, parse, sep } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { configFile } from '../config/config.ts';
import { docsFolder, syncedFolder } from '../config/text.ts';
import { decodeUtf8 } from '../decodeUtf8.ts';
import { entryKind, isSymbolicLink, pathKind } from '../pathKind.ts';
import { bundleSet, readFoundation } from './foundation.ts';
import type { Release } from './foundation.ts';
import { ocrRuleFile, ruleTextFolder } from './ocrRules.ts';
import { planOwned, readRecordAt, removeFile, staleStagingIn, writeFile } from './ownedFiles.ts';
import { parseRecord, recordFile, renderRecord } from './record.ts';
import type { SyncRecord } from './record.ts';
import { refuse } from './refusal.ts';
import type { SyncRefusal } from './refusal.ts';
import { brokenLink } from './syncedLinks.ts';

const ocrRulePrefix = `${ruleTextFolder}/`;
const pathSeparator = sep === '\\' ? /[/\\]+/u : /\/+/u;

const isOcrRuleKey = (key: string): boolean => key === ocrRuleFile || key.startsWith(ocrRulePrefix);

const isProjectSyncRecord = (record: SyncRecord): boolean =>
  record.agents !== undefined || Object.keys(record.files).some(isOcrRuleKey);

const isSameOrInside = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(`${folder}${sep}`);

// Resolves existing segments left-to-right so symlinks resolve before `..` (matching POSIX),
// while `missing/..` collapses before resolving any exposed symlink (matching recursive mkdir).
const resolveTargetPath = Effect.fn('resolveTargetPath')(function* (directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const { root } = parse(directory);
  let current = isAbsolute(directory) ? root : yield* fileSystem.realPath('.');
  const remainder = isAbsolute(directory) ? directory.slice(root.length) : directory;
  const segments = remainder.split(pathSeparator).filter((part) => part !== '' && part !== '.');
  const missing: string[] = [];
  let finalEntry = current;

  for (const segment of segments) {
    if (segment === '..') {
      if (missing.length > 0) {
        missing.pop();
      } else {
        current = dirname(current);
      }

      finalEntry = join(current, ...missing);

      continue;
    }

    if (missing.length > 0) {
      missing.push(segment);
      finalEntry = join(current, ...missing);

      continue;
    }

    const candidate = join(current, segment);

    finalEntry = candidate;

    const kind = yield* pathKind(candidate);

    if (kind === 'missing') {
      missing.push(segment);
    } else {
      current = yield* fileSystem.realPath(candidate);
    }
  }

  return { resolved: join(current, ...missing), finalEntry };
});

const projectSyncedPath = Effect.fn('projectSyncedPath')(function* (projectRoot: string) {
  const docsPath = join(projectRoot, docsFolder);
  const syncedPath = join(projectRoot, syncedFolder);
  const docsIsLink = yield* isSymbolicLink(docsPath);
  const syncedIsLink = yield* isSymbolicLink(syncedPath);

  if (docsIsLink || syncedIsLink) {
    return syncedPath;
  }

  const { resolved } = yield* resolveTargetPath(syncedPath);

  return resolved;
});

const hasProjectRecordAt = Effect.fn('hasProjectRecordAt')(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = join(folder, recordFile);
  const kind = yield* entryKind(path);

  if (kind !== 'file') {
    return false;
  }

  const bytes = yield* fileSystem.readFile(path);
  const text = decodeUtf8(bytes);

  if (text === undefined) {
    return false;
  }

  const parsed = parseRecord(text);

  return parsed.kind === 'valid' && isProjectSyncRecord(parsed.record);
});

// Walks ancestors of the resolved destination so `docs/stomme` and any folder inside it are
// recognized even before the first sync or when `stomme.toml` is temporarily missing.
const isOwnedByProjectSync = Effect.fn('isOwnedByProjectSync')(function* (resolved: string) {
  let ancestor = resolved;

  for (;;) {
    const configKind = yield* entryKind(join(ancestor, configFile));

    if (configKind !== 'missing') {
      const syncedRoot = yield* projectSyncedPath(ancestor);

      if (isSameOrInside(resolved, syncedRoot)) {
        return true;
      }
    }

    if (ancestor !== resolved) {
      const hasRecord = yield* hasProjectRecordAt(ancestor);

      if (hasRecord) {
        return true;
      }
    }

    const parent = dirname(ancestor);

    if (parent === ancestor) {
      return false;
    }

    ancestor = parent;
  }
});

const checkDirectoryEntry = Effect.fn('checkDirectoryEntry')(function* (
  path: string,
  reportedPath: string,
) {
  const kind = yield* entryKind(path);

  if (kind === 'link') {
    return yield* refuse({ reason: 'symbolic-link', path: reportedPath });
  }

  if (kind !== 'missing' && kind !== 'directory') {
    return yield* refuse({ reason: 'not-a-directory', path: reportedPath });
  }

  return yield* Effect.void;
});

const validateTargetDirectory = Effect.fn('validateTargetDirectory')(function* (directory: string) {
  yield* checkDirectoryEntry(directory, directory);

  const { resolved: target, finalEntry } = yield* resolveTargetPath(directory);

  yield* checkDirectoryEntry(finalEntry, directory);

  const ownedByProject = yield* isOwnedByProjectSync(target);

  if (ownedByProject) {
    return yield* refuse({ reason: 'project-synced-folder', path: directory });
  }

  const record = yield* readRecordAt(target, recordFile);

  if (record !== undefined && isProjectSyncRecord(record)) {
    return yield* refuse({ reason: 'project-synced-folder', path: directory });
  }

  return { target, record };
});

// Writes every guide of this release to the directory, which needs no project around it. Files
// the bundle does not name belong to the caller and stay as they are.
export const writeGuides = Effect.fn('writeGuides')(function* (
  directory: string,
  { foundation: foundationFolder, version }: Release,
): Effect.fn.Return<void, SyncRefusal | PlatformError.PlatformError, FileSystem.FileSystem> {
  const fileSystem = yield* FileSystem.FileSystem;
  const foundation = yield* readFoundation(foundationFolder);
  const files = bundleSet(foundation);
  const broken = brokenLink(files);

  if (broken !== undefined) {
    return yield* refuse({ reason: 'broken-link', path: broken.path, target: broken.target });
  }

  const { target, record } = yield* validateTargetDirectory(directory);
  const plan = yield* planOwned(target, '', files, record);
  const keys = [...Object.keys(plan.hashes), ...Object.keys(record?.files ?? {})];
  const folders = new Set(['.', ...keys.map((key) => dirname(key))]);
  const owned = new Set(keys);

  const stale = yield* Effect.forEach([...folders], (folder) => staleStagingIn(target, folder));

  yield* fileSystem.makeDirectory(target, { recursive: true });

  for (const path of stale.flat()) {
    if (!owned.has(path)) {
      yield* removeFile(target, path);
    }
  }

  for (const file of plan.writes) {
    yield* writeFile(target, file.key, file.content);
  }

  for (const key of plan.deletes) {
    yield* removeFile(target, key);
  }

  return yield* writeFile(
    target,
    recordFile,
    renderRecord({ version, agents: undefined, files: plan.hashes }),
  );
});
