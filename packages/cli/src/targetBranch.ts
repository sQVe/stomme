import { Effect } from 'effect';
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

export const resolveTarget = (
  root: string,
  { kind, reference }: TargetBranch,
): Spawned<string | undefined> =>
  kind === 'remoteTracking' ? resolveTracking(root, reference) : resolveCommit(root, reference);

// `./` makes the path relative to the project folder, which may sit inside a larger repository.
// `ls-tree` prints nothing for a path the tree lacks, and fails when Git cannot read the tree, so a
// damaged target never passes for one without the file.
export const readFileAt = Effect.fn('readFileAt')(function* (
  root: string,
  commit: string,
  path: string,
  reference: string,
) {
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

const readResolved = Effect.fn('readResolved')(function* (
  root: string,
  target: TargetBranch,
  path: string,
) {
  const commit = yield* resolveTarget(root, target);

  if (commit === undefined) {
    const reason = `the ref \`${target.reference}\` does not resolve`;

    return { kind: 'unavailable', reason } satisfies TargetFile;
  }

  return yield* readFileAt(root, commit, path, target.reference);
});

// Reads a file of the project from the target branch. A target that does not resolve, or a `git`
// that cannot run, makes the file unavailable, so the caller reports it instead of failing.
export const readTargetFile = (
  root: string,
  target: TargetBranch,
  path: string,
): Effect.Effect<TargetFile, never, ChildProcessSpawner.ChildProcessSpawner> =>
  readResolved(root, target, path).pipe(
    Effect.catch((error) =>
      Effect.succeed<TargetFile>({
        kind: 'unavailable',
        reason: `could not run \`git\`: ${error.message}`,
      }),
    ),
  );
