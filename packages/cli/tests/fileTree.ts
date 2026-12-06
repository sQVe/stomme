import { dirname, join } from 'node:path';

import { Effect, FileSystem, Option, Result } from 'effect';
import type { PlatformError } from 'effect';

import { InstallationRefusal, SyncRefusal } from '../src/sync/syncRefusal.ts';

export interface FoundRefusal {
  readonly reason: string;
  readonly path: string;
}

type Files<Value> = Effect.Effect<Value, PlatformError.PlatformError, FileSystem.FileSystem>;

// Every file under the folder with its modification time and text, so a test sees any write.
export const snapshot = (folder: string): Files<Record<string, string>> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const exists = yield* fileSystem.exists(folder);
    const entries = exists ? yield* fileSystem.readDirectory(folder, { recursive: true }) : [];
    const files: Record<string, string> = {};

    for (const entry of entries.toSorted()) {
      const path = join(folder, entry);
      const info = yield* fileSystem.stat(path);

      if (info.type === 'File') {
        const text = yield* fileSystem.readFileString(path);
        const modified = Option.getOrUndefined(info.mtime)?.getTime();

        files[entry] = `${modified} ${text}`;
      }
    }

    return files;
  });

export const readText = (folder: string, path: string): Files<string> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    return yield* fileSystem.readFileString(join(folder, path));
  });

export const writeText = (folder: string, path: string, text: string): Files<void> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    yield* fileSystem.makeDirectory(dirname(join(folder, path)), { recursive: true });
    yield* fileSystem.writeFileString(join(folder, path), text);
  });

export const linkTo = (folder: string, target: string, link: string): Files<void> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    yield* fileSystem.symlink(join(folder, target), join(folder, link));
  });

export const removeFolder = (folder: string, path: string): Files<void> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    yield* fileSystem.remove(join(folder, path), { recursive: true });
  });

export const fileExists = (folder: string, path: string): Files<boolean> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    return yield* fileSystem.exists(join(folder, path));
  });

// The reason and path of a refusal, or undefined when the run succeeded or failed another way.
export const refusalOf = (result: Result.Result<unknown, unknown>): FoundRefusal | undefined => {
  if (Result.isSuccess(result)) {
    return undefined;
  }

  const { failure } = result;

  if (failure instanceof SyncRefusal) {
    const { reason, path } = failure.refusal;

    return { reason, path };
  }

  if (failure instanceof InstallationRefusal) {
    const [problem] = failure.problems;

    return problem === undefined ? undefined : { reason: problem.rule, path: problem.path };
  }

  return undefined;
};
