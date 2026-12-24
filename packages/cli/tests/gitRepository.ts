import { Effect } from 'effect';
import type { PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { runGit } from '../src/git/git.ts';

type Git<Value> = Effect.fn.Return<
  Value,
  PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
>;

const identity = [
  '-c',
  'user.name=stomme',
  '-c',
  'user.email=stomme@localhost',
  '-c',
  'commit.gpgSign=false',
];

export const git = Effect.fn('git')(function* (
  root: string,
  gitArguments: readonly string[],
): Git<string> {
  const output = yield* runGit(root, gitArguments);

  if (output.exitCode !== 0) {
    return yield* Effect.die(new Error(`git ${gitArguments.join(' ')} failed in ${root}`));
  }

  return output.stdout.trim();
});

// Commits every file in the folder and returns the commit.
export const commitAll = Effect.fn('commitAll')(function* (
  root: string,
  message: string,
): Git<string> {
  yield* git(root, ['add', '--all']);

  yield* git(root, [
    ...identity,
    'commit',
    '--quiet',
    '--allow-empty',
    '--no-verify',
    '-m',
    message,
  ]);

  return yield* git(root, ['rev-parse', 'HEAD']);
});

export const initRepository = Effect.fn('initRepository')(function* (root: string): Git<void> {
  yield* git(root, ['-c', 'init.defaultBranch=main', 'init', '--quiet']);
});
