import { dirname } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { entryKind } from '../pathKind.ts';
import { bundleSet, readFoundation } from './foundation.ts';
import type { Release } from './foundation.ts';
import { planOwned, readRecordAt, removeFile, staleStagingIn, writeFile } from './ownedFiles.ts';
import { brokenLink } from './syncedLinks.ts';
import { recordFile, renderRecord } from './syncRecord.ts';
import { refuse } from './syncRefusal.ts';
import type { SyncRefusal } from './syncRefusal.ts';

// Writes every guide of this release to the directory, which needs no project around it. Files
// the bundle does not name belong to the caller and stay as they are.
export const writeGuides = (
  directory: string,
  { foundation: foundationFolder, version }: Release,
): Effect.Effect<void, SyncRefusal | PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const foundation = yield* readFoundation(foundationFolder);
    const files = bundleSet(foundation);
    const broken = brokenLink(files);

    if (broken !== undefined) {
      yield* refuse({ reason: 'broken-link', path: broken.path, target: broken.target });
    }

    const kind = yield* entryKind(directory);

    if (kind === 'link') {
      yield* refuse({ reason: 'symbolic-link', path: directory });
    }

    if (kind !== 'missing' && kind !== 'directory') {
      yield* refuse({ reason: 'not-a-directory', path: directory });
    }

    const record = yield* readRecordAt(directory, recordFile);
    const plan = yield* planOwned(directory, '', files, record);
    const keys = [...Object.keys(plan.hashes), ...Object.keys(record?.files ?? {})];
    const folders = new Set(['.', ...keys.map((key) => dirname(key))]);
    const owned = new Set(keys);

    const stale = yield* Effect.all(
      [...folders].map((folder) => staleStagingIn(directory, folder)),
    );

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

    yield* writeFile(
      directory,
      recordFile,
      renderRecord({ version, agents: undefined, files: plan.hashes }),
    );
  });
