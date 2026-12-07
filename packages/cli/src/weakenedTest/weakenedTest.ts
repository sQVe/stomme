import { join } from 'node:path';

import { Effect, FileSystem, Result } from 'effect';
import type { PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { runGit } from '../git.ts';
import { entryKind } from '../pathKind.ts';
import type { Problem } from '../problem.ts';
import { readFileAt, resolveTarget } from '../targetBranch.ts';
import type { TargetBranch } from '../targetBranch.ts';
import { addedLines, changedPaths } from './changes.ts';
import type { ChangedPath } from './changes.ts';
import { weakenedTestProblems } from './problems.ts';
import type { ComparedFile } from './problems.ts';

const problemAt = (path: string, message: string): Problem => ({
  rule: 'weakened-test',
  path,
  message,
});

// A folder outside a repository, or a repository with no commit, has no target branch yet. A
// history that Git cannot read counts as one. Git reports a `.git` it cannot open the same way as no
// repository, so that case reports nothing.
const hasHistory = Effect.fn('hasHistory')(function* (root: string) {
  const repository = yield* runGit(root, ['rev-parse', '--git-dir']);

  if (repository.exitCode !== 0) {
    return false;
  }

  const commits = yield* runGit(root, ['rev-list', '--all', '--count']);

  return commits.exitCode !== 0 || commits.stdout.trim() !== '0';
});

// Only a regular file reached without a link declares cases. A link, in the path or at its end,
// would compare text from another file, which the diff of this path never shows.
const readCurrent = Effect.fn('readCurrent')(function* (root: string, path: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const absolute = join(root, path);

  if ((yield* entryKind(absolute)) !== 'file') {
    return undefined;
  }

  const resolved = yield* fileSystem.realPath(absolute);
  const unlinked = join(yield* fileSystem.realPath(root), path);

  return resolved === unlinked ? yield* fileSystem.readFileString(absolute) : undefined;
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

// The changed files, or the one problem that stops the comparison.
const compareChanges = Effect.fn('compareChanges')(function* (
  root: string,
  target: TargetBranch,
): Effect.fn.Return<
  Result.Result<ComparedFile[], Problem>,
  PlatformError.PlatformError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> {
  const { reference } = target;
  const commit = yield* resolveTarget(root, target);

  if (Result.isFailure(commit)) {
    const message = `${commit.failure}; fetch \`${reference}\` and try again`;

    return (yield* hasHistory(root))
      ? Result.fail(problemAt(reference, message))
      : Result.succeed([]);
  }

  const listed = yield* runGit(root, [...diffArguments, '--name-status', '-z', commit.success]);

  if (listed.exitCode !== 0) {
    const message = `cannot compare the working tree with \`${reference}\``;

    return Result.fail(problemAt(reference, message));
  }

  const files: ComparedFile[] = [];

  for (const changed of changedPaths(listed.stdout)) {
    // Decoding replaces bytes that are not UTF-8, so such a path may name no file Git can read
    // back. A checked source with U+FFFD stops the comparison rather than pass unread.
    if (`${changed.base}${changed.current}`.includes('\uFFFD')) {
      const message = `cannot compare a path that is not valid UTF-8 with \`${reference}\``;

      return Result.fail(problemAt(reference, message));
    }

    const compared = yield* compareFile(root, commit.success, reference, changed);

    if (Result.isFailure(compared)) {
      return Result.fail(compared.failure);
    }

    files.push(compared.success);
  }

  return Result.succeed(files);
});

// Compares the working tree of the project with the target branch. A `git` that cannot run fails
// the check, so the gate never passes without a comparison.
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
    Effect.map(
      Result.match({
        onFailure: (problem) => [problem],
        onSuccess: (files) => weakenedTestProblems(files, target.reference, deletionsApproved),
      }),
    ),
  );
