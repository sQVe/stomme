import { Effect, Result } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { runGit } from './git.ts';
import type { GitOutput } from './git.ts';
import type { TargetConfig } from './violation.ts';

type GitRun = Result.Result<GitOutput, string>;

type Resolved = Result.Result<string, string>;

// A remote-tracking target resolves only as that full ref, so a tag named `origin/<branch>` cannot
// stand in for the fetched branch. An expression from `--base` resolves as any revision.
export interface TargetBranch {
  readonly kind: 'remoteTracking' | 'expression';
  readonly reference: string;
}

// GitHub sets `GITHUB_BASE_REF` to an empty string outside pull request runs.
export const targetBranch = (
  base: string | undefined,
  githubBaseRef: string | undefined,
): TargetBranch => {
  if (base !== undefined) {
    return { kind: 'expression', reference: base };
  }

  const branch = githubBaseRef === undefined || githubBaseRef === '' ? 'main' : githubBaseRef;

  return { kind: 'remoteTracking', reference: `refs/remotes/origin/${branch}` };
};

const git = (root: string, gitArguments: readonly string[]) =>
  runGit(root, gitArguments).pipe(
    Effect.map((output): GitRun => Result.succeed(output)),
    Effect.catch((error) =>
      Effect.succeed<GitRun>(Result.fail(`could not run \`git\`: ${error.message}`)),
    ),
  );

const unresolved = (reference: string): string => `the ref \`${reference}\` does not resolve`;

const resolveCommit = Effect.fn('resolveCommit')(function* (
  root: string,
  revision: string,
  reference: string,
) {
  const run = yield* git(root, ['rev-parse', '--verify', '--quiet', `${revision}^{commit}`]);

  return Result.flatMap(run, ({ exitCode, stdout }): Resolved =>
    exitCode === 0 ? Result.succeed(stdout.trim()) : Result.fail(unresolved(reference)),
  );
});

const resolveTracking = Effect.fn('resolveTracking')(function* (root: string, reference: string) {
  const run = yield* git(root, ['show-ref', '--verify', '--hash', reference]);

  if (Result.isFailure(run)) {
    return Result.fail(run.failure);
  }

  if (run.success.exitCode !== 0) {
    return Result.fail(unresolved(reference));
  }

  return yield* resolveCommit(root, run.success.stdout.trim(), reference);
});

// Resolves the target to a commit, or gives the reason it does not resolve.
export const resolveTarget = (
  root: string,
  { kind, reference }: TargetBranch,
): Effect.Effect<Resolved, never, ChildProcessSpawner.ChildProcessSpawner> =>
  kind === 'remoteTracking'
    ? resolveTracking(root, reference)
    : resolveCommit(root, reference, reference);

// `./` makes the path relative to the project folder, which may sit inside a larger repository.
const readConfigAt = Effect.fn('readConfigAt')(function* (
  root: string,
  commit: string,
  reference: string,
) {
  const object = `${commit}:./stomme.toml`;
  const present = yield* git(root, ['cat-file', '-e', object]);

  if (Result.isFailure(present)) {
    return { kind: 'unavailable', reason: present.failure } satisfies TargetConfig;
  }

  if (present.success.exitCode !== 0) {
    return { kind: 'noConfig' } satisfies TargetConfig;
  }

  const shown = yield* git(root, ['show', object]);

  if (Result.isFailure(shown)) {
    return { kind: 'unavailable', reason: shown.failure } satisfies TargetConfig;
  }

  if (shown.success.exitCode !== 0) {
    const reason = `cannot read \`stomme.toml\` from \`${reference}\``;

    return { kind: 'unavailable', reason } satisfies TargetConfig;
  }

  return { kind: 'config', text: shown.success.stdout } satisfies TargetConfig;
});

export const readTargetConfig = Effect.fn('readTargetConfig')(function* (
  root: string,
  target: TargetBranch,
): Effect.fn.Return<TargetConfig, never, ChildProcessSpawner.ChildProcessSpawner> {
  const commit = yield* resolveTarget(root, target);

  if (Result.isFailure(commit)) {
    return { kind: 'unavailable', reason: commit.failure };
  }

  return yield* readConfigAt(root, commit.success, target.reference);
});
