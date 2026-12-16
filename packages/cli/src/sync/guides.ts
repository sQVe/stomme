import { basename, dirname, join, resolve } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { configFile } from '../config/config.ts';
import { docsFolder, syncedFolder } from '../config/text.ts';
import { entryKind, pathKind } from '../pathKind.ts';
import { bundleSet, readFoundation } from './foundation.ts';
import type { Release } from './foundation.ts';
import { ocrRuleFile, ruleTextFolder } from './ocrRules.ts';
import { planOwned, readRecordAt, removeFile, staleStagingIn, writeFile } from './ownedFiles.ts';
import { recordFile, renderRecord } from './record.ts';
import type { SyncRecord } from './record.ts';
import { refuse } from './refusal.ts';
import type { SyncRefusal } from './refusal.ts';
import { brokenLink } from './syncedLinks.ts';

const syncedFolderName = basename(syncedFolder);
const ocrRulePrefix = `${ruleTextFolder}/`;

const isOcrRuleKey = (key: string): boolean => key === ocrRuleFile || key.startsWith(ocrRulePrefix);

const isProjectSyncRecord = (record: SyncRecord): boolean =>
  record.agents !== undefined || Object.keys(record.files).some(isOcrRuleKey);

const canonicalPath = Effect.fn('canonicalPath')(function* (directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const tail: string[] = [];
  let current = directory;

  for (;;) {
    const kind = yield* pathKind(current);

    if (kind !== 'missing') {
      const base = yield* fileSystem.realPath(current);

      return join(base, ...tail.toReversed());
    }

    const parent = dirname(current);

    if (parent === current) {
      return resolve(directory);
    }

    tail.push(basename(current));
    current = parent;
  }
});

// Walks ancestors of the target folder so `docs/stomme` and any folder inside it are recognized
// even before the project's first `stomme sync`.
const isInsideProjectSyncedFolder = Effect.fn('isInsideProjectSyncedFolder')(function* (
  directory: string,
) {
  let candidate = yield* canonicalPath(directory);

  for (;;) {
    const parent = dirname(candidate);

    if (parent === candidate) {
      return false;
    }

    const projectRoot = dirname(parent);

    const matchesSyncedFolder =
      basename(candidate) === syncedFolderName && basename(parent) === docsFolder;

    if (matchesSyncedFolder) {
      const configKind = yield* pathKind(join(projectRoot, configFile));

      if (configKind === 'file') {
        return true;
      }
    }

    candidate = parent;
  }
});

const validateTargetDirectory = Effect.fn('validateTargetDirectory')(function* (directory: string) {
  const kind = yield* entryKind(directory);

  if (kind === 'link') {
    return yield* refuse({ reason: 'symbolic-link', path: directory });
  }

  if (kind !== 'missing' && kind !== 'directory') {
    return yield* refuse({ reason: 'not-a-directory', path: directory });
  }

  const inProjectSyncedFolder = yield* isInsideProjectSyncedFolder(directory);

  if (inProjectSyncedFolder) {
    return yield* refuse({ reason: 'project-synced-folder', path: directory });
  }

  const record = yield* readRecordAt(directory, recordFile);

  if (record !== undefined && isProjectSyncRecord(record)) {
    return yield* refuse({ reason: 'project-synced-folder', path: directory });
  }

  return record;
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

  const record = yield* validateTargetDirectory(directory);
  const plan = yield* planOwned(directory, '', files, record);
  const keys = [...Object.keys(plan.hashes), ...Object.keys(record?.files ?? {})];
  const folders = new Set(['.', ...keys.map((key) => dirname(key))]);
  const owned = new Set(keys);

  const stale = yield* Effect.forEach([...folders], (folder) => staleStagingIn(directory, folder));

  yield* fileSystem.makeDirectory(directory, { recursive: true });

  for (const path of stale.flat()) {
    if (!owned.has(path)) {
      yield* removeFile(directory, path);
    }
  }

  for (const file of plan.writes) {
    yield* writeFile(directory, file.key, file.content);
  }

  for (const key of plan.deletes) {
    yield* removeFile(directory, key);
  }

  return yield* writeFile(
    directory,
    recordFile,
    renderRecord({ version, agents: undefined, files: plan.hashes }),
  );
});
