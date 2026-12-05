import { dirname, join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError, Scope } from 'effect';

// Writes the files, keyed by path, into a temporary directory that the scope removes.
export const writeProject = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, PlatformError.PlatformError, FileSystem.FileSystem | Scope.Scope> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* fileSystem.makeTempDirectoryScoped();

    for (const [path, text] of Object.entries(files)) {
      const target = join(root, path);

      yield* fileSystem.makeDirectory(dirname(target), { recursive: true });
      yield* fileSystem.writeFileString(target, text);
    }

    return root;
  });
