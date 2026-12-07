import { join } from 'node:path';

import { Effect, FileSystem, Result } from 'effect';
import type { PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { runGit } from '../git.ts';
import type { Problem } from '../problem.ts';
import { readFileAt, resolveTarget } from '../targetBranch.ts';
import type { TargetBranch } from '../targetBranch.ts';
import { addedLines, changedPaths } from './changes.ts';
import type { ChangedPath } from './changes.ts';
import { weakenedTestProblems } from './problems.ts';
import type { ComparedFile } from './problems.ts';

// Each comparison either yields its files or stops the check with one problem.
type Compared =
  | { readonly kind: 'files'; readonly files: readonly ComparedFile[] }
  | { readonly kind: 'stopped'; readonly problem: Problem };

const problemAt = (path: string, message: string): Problem => ({
  rule: 'weakened-test',
  path,
  message,
});

const stopped = (path: string, message: string): Compared => ({
  kind: 'stopped',
  problem: problemAt(path, message),
});

// A folder outside a repository, or a repository with no commit, has no target branch yet.
const hasHistory = Effect.fn('hasHistory')(function* (root: string) {
  const repository = yield* runGit(root, ['rev-parse', '--git-dir']);

  if (repository.exitCode !== 0) {
    return false;
  }

  const commits = yield* runGit(root, ['rev-list', '--all', '--count']);

  return commits.exitCode === 0 && commits.stdout.trim() !== '0';
});

const readCurrent = Effect.fn('readCurrent')(function* (root: string, path: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const absolute = join(root, path);

  return (yield* fileSystem.exists(absolute))
    ? yield* fileSystem.readFileString(absolute)
    : undefined;
});

const diffArguments = ['diff', '-M', '--no-color', '--no-ext-diff', '--relative'];

const readAdded = Effect.fn('readAdded')(function* (
  root: string,
  commit: string,
  { base, current }: ChangedPath,
) {
  const paths = base === current ? [base] : [base, current];

  const diff = yield* runGit(root, [
    '--literal-pathspecs',
    ...diffArguments,
    '--unified=0',
    '--text',
    commit,
    '--',
    ...paths,
  ]);

  return diff.exitCode === 0 ? addedLines(diff.stdout) : undefined;
});

const compareFile = Effect.fn('compareFile')(function* (
  root: string,
  commit: string,
  reference: string,
  changed: ChangedPath,
) {
  const baseFile = yield* readFileAt(root, commit, changed.base, reference);

  if (baseFile.kind === 'unavailable') {
    return Result.fail(problemAt(changed.base, baseFile.reason));
  }

  const added = yield* readAdded(root, commit, changed);

  if (added === undefined) {
    const message = `cannot compare \`${changed.current}\` with \`${reference}\``;

    return Result.fail(problemAt(changed.current, message));
  }

  const file: ComparedFile = {
    ...changed,
    baseText: baseFile.kind === 'text' ? baseFile.text : undefined,
    currentText: yield* readCurrent(root, changed.current),
    added,
  };

  return Result.succeed(file);
});

const compareChanges = Effect.fn('compareChanges')(function* (
  root: string,
  target: TargetBranch,
): Effect.fn.Return<
  Compared,
  PlatformError.PlatformError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> {
  const { reference } = target;
  const commit = yield* resolveTarget(root, target);

  if (commit === undefined) {
    return (yield* hasHistory(root))
      ? stopped(
          reference,
          `the ref \`${reference}\` does not resolve; fetch the target branch and try again`,
        )
      : { kind: 'files', files: [] };
  }

  const listed = yield* runGit(root, [...diffArguments, '--name-status', '-z', commit]);

  if (listed.exitCode !== 0) {
    return stopped(reference, `cannot compare the working tree with \`${reference}\``);
  }

  const files: ComparedFile[] = [];

  for (const changed of changedPaths(listed.stdout)) {
    const compared = yield* compareFile(root, commit, reference, changed);

    if (Result.isFailure(compared)) {
      return { kind: 'stopped', problem: compared.failure } satisfies Compared;
    }

    files.push(compared.success);
  }

  return { kind: 'files', files };
});

// Compares the working tree of the project with the target branch. A `git` that cannot run
// reports its cause, so the gate never passes without a comparison.
export const checkWeakenedTests = (
  root: string,
  target: TargetBranch,
  deletionsApproved: boolean,
): Effect.Effect<
  Problem[],
  PlatformError.PlatformError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> =>
  compareChanges(root, target).pipe(
    Effect.map((compared) =>
      compared.kind === 'stopped'
        ? [compared.problem]
        : weakenedTestProblems(compared.files, target.reference, deletionsApproved),
    ),
  );
