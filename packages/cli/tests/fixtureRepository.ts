import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { commitAll, git, initRepository } from './gitRepository.ts';

const baseFolder = '.git-base';

// Commits the target branch's files as `refs/remotes/origin/main` and leaves only `.git` behind.
const commitTarget = Effect.fn('commitTarget')(function* (root: string, base: string) {
  const fileSystem = yield* FileSystem.FileSystem;

  yield* fileSystem.copy(base, root);
  yield* initRepository(root);
  const commit = yield* commitAll(root, 'target');
  yield* git(root, ['update-ref', 'refs/remotes/origin/main', commit]);

  for (const name of yield* fileSystem.readDirectory(root)) {
    if (name !== '.git') {
      yield* fileSystem.remove(join(root, name), { recursive: true });
    }
  }
});

// Copies a rule fixture to a temporary folder, so the checks that compare with a target branch
// never read the stomme repository around it. A fixture that compares with a target branch keeps
// that branch's files in `.git-base/`, and its copy is a repository whose `refs/remotes/origin/main`
// holds those files, with the fixture's files staged as a change would commit them. Any other copy
// sits outside a repository.
export const fixtureRepository = Effect.fn('fixtureRepository')(function* (
  fixture: string,
): Effect.fn.Return<
  string,
  PlatformError.PlatformError,
  FileSystem.FileSystem | Scope.Scope | ChildProcessSpawner.ChildProcessSpawner
> {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* fileSystem.makeTempDirectoryScoped();
  const base = join(fixture, baseFolder);

  const hasBase = yield* fileSystem.exists(base);

  if (hasBase) {
    yield* commitTarget(root, base);
  }

  for (const name of yield* fileSystem.readDirectory(fixture)) {
    if (name !== baseFolder) {
      yield* fileSystem.copy(join(fixture, name), join(root, name));
    }
  }

  if (hasBase) {
    yield* git(root, ['add', '--all']);
  }

  return root;
});
