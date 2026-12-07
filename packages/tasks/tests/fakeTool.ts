import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError, Scope } from 'effect';

const executable = 0o755;

// Writes a shell script that stands in for a tool, in a temporary directory that the scope
// removes, and returns its path.
export const fakeTool = Effect.fn('fakeTool')(function* (
  body: string,
  name?: string,
): Effect.fn.Return<string, PlatformError.PlatformError, FileSystem.FileSystem | Scope.Scope> {
  const fileSystem = yield* FileSystem.FileSystem;
  const folder = yield* fileSystem.makeTempDirectoryScoped();
  const path = join(folder, name ?? 'tool');

  yield* fileSystem.writeFileString(path, `#!/bin/sh\n${body}\n`);
  yield* fileSystem.chmod(path, executable);

  return path;
});
