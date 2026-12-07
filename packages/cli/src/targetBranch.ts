import { Effect, Schema } from 'effect';
import type { PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { runGit } from './git.ts';

// A remote-tracking target must exist under exactly that full ref, so no ref of another kind that
// Git would also accept for the name, such as a tag named `refs/remotes/origin/<branch>`, can stand
// in for the fetched branch. An expression from `--base` resolves as any revision.
export interface TargetBranch {
  readonly kind: 'remoteTracking' | 'expression';
  readonly reference: string;
}

export type TargetFile =
  | { readonly kind: 'missing' }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'unavailable'; readonly reason: string };

type Spawned<Value> = Effect.Effect<
  Value,
  PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
>;

// The target does not name a commit, or shares none with `HEAD`.
export class TargetUnresolved extends Schema.TaggedError<
  TargetUnresolved,
  { readonly brand: unique symbol }
>()('TargetUnresolved', { reason: Schema.String }) {}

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

// The commit, or `undefined` when the revision does not name one.
const resolveCommit = (root: string, revision: string): Spawned<string | undefined> =>
  Effect.map(
    runGit(root, ['rev-parse', '--verify', '--quiet', `${revision}^{commit}`]),
    ({ exitCode, stdout }) => (exitCode === 0 ? stdout.trim() : undefined),
  );

const resolveTracking = Effect.fn('resolveTracking')(function* (root: string, reference: string) {
  const { exitCode, stdout } = yield* runGit(root, ['show-ref', '--verify', '--hash', reference]);

  return exitCode === 0 ? yield* resolveCommit(root, stdout.trim()) : undefined;
});

// The commit the change forked from: the merge base of `HEAD` and the target. Commits that the
// target gained after the fork are not the change's, so a branch behind the target, or a release
// tag checked after the target moved on, compares only its own work.
export const resolveTarget = Effect.fn('resolveTarget')(function* (
  root: string,
  { kind, reference }: TargetBranch,
): Effect.fn.Return<
  string,
  TargetUnresolved | PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
> {
  const commit =
    kind === 'remoteTracking'
      ? yield* resolveTracking(root, reference)
      : yield* resolveCommit(root, reference);

  if (commit === undefined) {
    return yield* new TargetUnresolved({ reason: `the ref \`${reference}\` does not resolve` });
  }

  const mergeBase = yield* runGit(root, ['merge-base', 'HEAD', commit]);

  // `git merge-base` exits 1 only when the histories share no commit.
  if (mergeBase.exitCode === 1) {
    return yield* new TargetUnresolved({
      reason: `\`HEAD\` shares no commit with \`${reference}\``,
    });
  }

  if (mergeBase.exitCode !== 0) {
    return yield* new TargetUnresolved({
      reason: `Git cannot find the merge base of \`HEAD\` and \`${reference}\``,
    });
  }

  return mergeBase.stdout.trim();
});

// `./` makes the path relative to the project folder, which may sit inside a larger repository.
// `ls-tree` prints nothing for a path the tree lacks, and fails when Git cannot read the tree, so a
// damaged target never passes for one without the file.
export const readFileAt = Effect.fn('readFileAt')(function* (
  root: string,
  commit: string,
  path: string,
  reference: string,
): Effect.fn.Return<
  TargetFile,
  PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
> {
  const unreadable = {
    kind: 'unavailable',
    reason: `cannot read \`${path}\` from \`${reference}\``,
  } satisfies TargetFile;

  const listed = yield* runGit(root, ['ls-tree', '--name-only', commit, '--', `./${path}`]);

  if (listed.exitCode !== 0) {
    return unreadable;
  }

  if (listed.stdout.trim() === '') {
    return { kind: 'missing' } satisfies TargetFile;
  }

  const shown = yield* runGit(root, ['show', `${commit}:./${path}`]);

  if (shown.exitCode !== 0) {
    return unreadable;
  }

  return { kind: 'text', text: shown.stdout } satisfies TargetFile;
});

// Reads a file of the project from the target branch. A target that does not resolve makes the
// file unavailable, so the caller reports it. A `git` that cannot run fails the read.
export const readTargetFile = Effect.fn('readTargetFile')(
  function* (
    root: string,
    target: TargetBranch,
    path: string,
  ): Effect.fn.Return<
    TargetFile,
    TargetUnresolved | PlatformError.PlatformError,
    ChildProcessSpawner.ChildProcessSpawner
  > {
    const commit = yield* resolveTarget(root, target);

    return yield* readFileAt(root, commit, path, target.reference);
  },
  Effect.catchTag('TargetUnresolved', ({ reason }) =>
    Effect.succeed({ kind: 'unavailable', reason } satisfies TargetFile),
  ),
);
