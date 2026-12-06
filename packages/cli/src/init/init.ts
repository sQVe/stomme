import { Effect, Option, Stream } from 'effect';
import type { Config, FileSystem, PlatformError, Schema } from 'effect';

import type { Release } from '../sync/foundation.ts';
import { writeFile } from '../sync/ownedFiles.ts';
import { syncProject } from '../sync/sync.ts';
import type { InstallationRefusal, SyncRefusal } from '../sync/syncRefusal.ts';
import { DirectoryEntries } from './directoryEntries.ts';
import { planInit } from './initPlan.ts';
import { refuseInit } from './initRefusal.ts';
import type { InitRefusal } from './initRefusal.ts';
import type { InitRequest } from './initRequest.ts';
import { resolveReleaseCommit } from './releaseCommit.ts';
import { readStarters } from './starter.ts';

const keptEntry = '.git';

const checkEmpty = (root: string) =>
  Effect.gen(function* () {
    const directory = yield* DirectoryEntries;
    const otherEntries = Stream.filter(directory.readNames(root), (name) => name !== keptEntry);
    const entry = yield* Stream.runHead(otherEntries);

    if (Option.isSome(entry)) {
      yield* refuseInit({ reason: 'not-empty', path: entry.value });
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
  FileSystem.FileSystem | DirectoryEntries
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
