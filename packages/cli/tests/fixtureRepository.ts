import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { commitAll, git, initRepository } from './gitRepository.ts';

const baseFolder = '.git-base';

// A rule fixture that compares with a target branch keeps that branch's files in `.git-base/`.
// Copies the fixture into a repository whose `refs/remotes/origin/main` holds those files and
// whose working tree holds the fixture, and returns the copy. Other fixtures stay where they are.
export const fixtureRepository = Effect.fn('fixtureRepository')(function* (
  fixture: string,
): Effect.fn.Return<
  string,
  PlatformError.PlatformError,
  FileSystem.FileSystem | Scope.Scope | ChildProcessSpawner.ChildProcessSpawner
> {
  const fileSystem = yield* FileSystem.FileSystem;

  if (!(yield* fileSystem.exists(join(fixture, baseFolder)))) {
    return fixture;
  }

  const root = yield* fileSystem.makeTempDirectoryScoped();

  yield* fileSystem.copy(join(fixture, baseFolder), root);
  yield* initRepository(root);
  const commit = yield* commitAll(root, 'target');
  yield* git(root, ['update-ref', 'refs/remotes/origin/main', commit]);

  for (const name of yield* fileSystem.readDirectory(root)) {
    if (name !== '.git') {
      yield* fileSystem.remove(join(root, name), { recursive: true });
    }
  }

  for (const name of yield* fileSystem.readDirectory(fixture)) {
    if (name !== baseFolder) {
      yield* fileSystem.copy(join(fixture, name), join(root, name));
    }
  }

  return root;
});
