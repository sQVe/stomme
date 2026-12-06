import { Effect, FileSystem } from 'effect';
import type { Config, PlatformError, Schema } from 'effect';

import type { Release } from '../sync/foundation.ts';
import { writeFile } from '../sync/ownedFiles.ts';
import { syncProject } from '../sync/sync.ts';
import type { InstallationRefusal, SyncRefusal } from '../sync/syncRefusal.ts';
import { planInit } from './initPlan.ts';
import { refuseInit } from './initRefusal.ts';
import type { InitRefusal } from './initRefusal.ts';
import type { InitRequest } from './initRequest.ts';
import { resolveReleaseCommit } from './releaseCommit.ts';
import { readStarters } from './starter.ts';

const keptEntry = '.git';

// Refuses from the names alone, so a folder with many entries is refused without reading one.
const checkEmpty = (root: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const names = yield* fileSystem.readDirectory(root);
    const entry = names.find((name) => name !== keptEntry);

    if (entry !== undefined) {
      yield* refuseInit({ reason: 'not-empty', path: entry });
    }
  });

// Plans every file before the first write, so a refusal leaves the folder as it was. Sync runs
// last, so the guides, the record and the managed block come from the code that updates them.
export const initProject = (
  root: string,
  request: InitRequest,
  release: Release,
): Effect.Effect<
  void,
  | InitRefusal
  | InstallationRefusal
  | SyncRefusal
  | Config.ConfigError
  | PlatformError.PlatformError
  | Schema.SchemaError,
  FileSystem.FileSystem
> =>
  Effect.gen(function* () {
    yield* checkEmpty(root);

    const starters = yield* readStarters(release.foundation, request.layers);
    const commit = yield* resolveReleaseCommit(release.version);
    const plan = planInit(request, starters, { version: release.version, commit });

    if (plan.kind === 'refused') {
      return yield* refuseInit(plan.refusal);
    }

    for (const { path, text } of plan.files) {
      yield* writeFile(root, path, text);
    }

    return yield* syncProject(root, release);
  });
