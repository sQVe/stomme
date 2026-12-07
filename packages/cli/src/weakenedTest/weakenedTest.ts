import { dirname, join } from 'node:path';

import { Effect, FileSystem, Schema } from 'effect';
import type { PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { runGit } from '../git.ts';
import { entryKind } from '../pathKind.ts';
import type { Problem } from '../problem.ts';
import { readFileAt, resolveTarget } from '../targetBranch.ts';
import type { TargetBranch, TargetUnresolved } from '../targetBranch.ts';
import { addedLines, changedPaths } from './changes.ts';
import type { ChangedPath } from './changes.ts';
import { weakenedTestProblems } from './problems.ts';
import type { ComparedFile } from './problems.ts';

// The one problem that stops the comparison, so the check reports it instead of the changes.
class ComparisonStopped extends Schema.TaggedError<
  ComparisonStopped,
  { readonly brand: unique symbol }
>()('ComparisonStopped', { path: Schema.String, message: Schema.String }) {}

const problemAt = (path: string, message: string): Problem => ({
  rule: 'weakened-test',
  path,
  message,
});

// Git reports a `.git` it cannot open the same way as no repository, so a `.git` entry in the root
// or a folder above it counts as a repository.
const hasGitEntry = Effect.fn('hasGitEntry')(function* (root: string) {
  const fileSystem = yield* FileSystem.FileSystem;

  for (let folder = root; ; folder = dirname(folder)) {
    if (yield* fileSystem.exists(join(folder, '.git'))) {
      return true;
    }

    if (dirname(folder) === folder) {
      return false;
    }
  }
});

// A folder outside a repository, or a repository with no commit, has no target branch yet. A
// repository or history that Git cannot read counts as one.
const hasHistory = Effect.fn('hasHistory')(function* (root: string) {
  const repository = yield* runGit(root, ['rev-parse', '--git-dir']);

  if (repository.exitCode !== 0) {
    return yield* hasGitEntry(root);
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

const diffArguments = ['diff', '-M', '--no-color', '--no-ext-diff', '--no-textconv', '--relative'];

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
  // Decoding replaces bytes that are not UTF-8, so such a path may name no file Git can read back.
  // A checked source with U+FFFD stops the comparison rather than pass unread.
  if (`${changed.base}${changed.current}`.includes('\uFFFD')) {
    return yield* new ComparisonStopped({
      path: reference,
      message: `cannot compare a path that is not valid UTF-8 with \`${reference}\``,
    });
  }

  const baseFile = yield* readFileAt(root, commit, changed.base, reference);

  if (baseFile.kind === 'unavailable') {
    return yield* new ComparisonStopped({ path: changed.base, message: baseFile.reason });
  }

  const added = yield* readAdded(root, commit, changed);

  if (added === undefined) {
    return yield* new ComparisonStopped({
      path: changed.current,
      message: `cannot compare \`${changed.current}\` with \`${reference}\``,
    });
  }

  const file: ComparedFile = {
    ...changed,
    baseText: baseFile.kind === 'text' ? baseFile.text : undefined,
    currentText: yield* readCurrent(root, changed.current),
    added,
  };

  return file;
});

const listChanges = Effect.fn('listChanges')(function* (
  root: string,
  commit: string,
  reference: string,
) {
  const listed = yield* runGit(root, [...diffArguments, '--name-status', '-z', commit]);

  if (listed.exitCode !== 0) {
    return yield* new ComparisonStopped({
      path: reference,
      message: `cannot compare the working tree with \`${reference}\``,
    });
  }

  return changedPaths(listed.stdout);
});

// A target that does not resolve stops the comparison, except in a project with no history yet.
const unresolvedTarget = Effect.fn('unresolvedTarget')(function* (
  root: string,
  reference: string,
  { reason }: TargetUnresolved,
) {
  if (!(yield* hasHistory(root))) {
    return [];
  }

  return yield* new ComparisonStopped({
    path: reference,
    message: `${reason}; fetch \`${reference}\` and try again`,
  });
});

const compareChanges = Effect.fn('compareChanges')(
  function* (
    root: string,
    target: TargetBranch,
  ): Effect.fn.Return<
    ComparedFile[],
    TargetUnresolved | ComparisonStopped | PlatformError.PlatformError,
    FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
  > {
    const { reference } = target;
    const commit = yield* resolveTarget(root, target);
    const changes = yield* listChanges(root, commit, reference);

    return yield* Effect.forEach(changes, (changed) =>
      compareFile(root, commit, reference, changed),
    );
  },
  (effect, root, target) =>
    Effect.catchTag(effect, 'TargetUnresolved', (unresolved) =>
      unresolvedTarget(root, target.reference, unresolved),
    ),
);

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
    Effect.map((files) => weakenedTestProblems(files, target.reference, deletionsApproved)),
    Effect.catchTag('ComparisonStopped', ({ path, message }) =>
      Effect.succeed([problemAt(path, message)]),
    ),
  );
