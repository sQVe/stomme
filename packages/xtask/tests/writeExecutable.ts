import { dirname } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

const executableMode = 0o700;

export const writeExecutable = (
  path: string,
  script: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    yield* fileSystem.makeDirectory(dirname(path), { recursive: true });
    yield* fileSystem.writeFileString(path, script);
    yield* fileSystem.chmod(path, executableMode);
  });
