import { posix } from 'node:path';

import { Effect, Schema } from 'effect';
import type { PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { runGit } from './git.ts';
import type { Problem } from './problem.ts';
import type { PullRequest } from './pullRequest.ts';

type LawAction = 'adds' | 'changes' | 'deletes';

interface LawChange {
  readonly path: string;
  readonly action: LawAction;
}

export const lawChangeLabel = 'stomme:law-change';

// Git cannot list the changes, so the check cannot tell whether a law changed.
export class LawComparisonFailed extends Schema.TaggedError<
  LawComparisonFailed,
  { readonly brand: unique symbol }
>()('LawComparisonFailed', { message: Schema.String }) {}

// Written guarantees live in the root `verification/laws/`. The checks that run them live in a
// `tests/laws/` folder at any depth, so a workspace package can keep its own.
export const isLawPath = (path: string): boolean => {
  const normalized = posix.normalize(path);

  return (
    normalized.startsWith('verification/laws/') ||
    normalized.startsWith('tests/laws/') ||
    normalized.includes('/tests/laws/')
  );
};

const renamedChange = (base: string, current: string): LawChange | undefined => {
  if (isLawPath(base) && isLawPath(current)) {
    return { path: current, action: 'changes' };
  }

  if (isLawPath(base)) {
    return { path: base, action: 'deletes' };
  }

  return isLawPath(current) ? { path: current, action: 'adds' } : undefined;
};

const plainChange = (status: string, path: string): LawChange | undefined => {
  if (!isLawPath(path)) {
    return undefined;
  }

  if (status === 'A') {
    return { path, action: 'adds' };
  }

  return { path, action: status === 'D' ? 'deletes' : 'changes' };
};

// Reads `git diff --name-status -z` output. A rename out of a law folder deletes a law, a rename
// into one adds a law, and a copy into one adds a law.
export const lawChanges = (output: string): LawChange[] => {
  const parts = output.split('\0');
  const changes: LawChange[] = [];

  for (let index = 0; index + 1 < parts.length; index += 2) {
    const status = parts[index] ?? '';
    const path = parts[index + 1] ?? '';
    const isRename = status.startsWith('R');
    const isCopy = status.startsWith('C');
    const current = isRename || isCopy ? (parts[index + 2] ?? '') : path;

    if (isRename || isCopy) {
      index += 1;
    }

    const plainStatus = isCopy ? 'A' : status.charAt(0);
    const change = isRename ? renamedChange(path, current) : plainChange(plainStatus, current);

    if (change !== undefined) {
      changes.push(change);
    }
  }

  return changes;
};

const problemOf = ({ path, action }: LawChange, reference: string): Problem => ({
  rule: 'law-change',
  path,
  message: `${action} a law where the change forked from \`${reference}\`; ask the owner first, then label the pull request \`${lawChangeLabel}\``,
});

const diffArguments = [
  'diff',
  '-M',
  '--no-color',
  '--no-ext-diff',
  '--relative',
  '--name-status',
  '-z',
];

// Compares the working tree with the commit the change forked from. An approved change reports
// nothing.
export const checkLawChanges = Effect.fn('checkLawChanges')(function* (
  root: string,
  commit: string,
  reference: string,
  approved: boolean,
): Effect.fn.Return<
  Problem[],
  LawComparisonFailed | PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
> {
  if (approved) {
    return [];
  }

  const listed = yield* runGit(root, [...diffArguments, commit]);

  if (listed.exitCode !== 0) {
    return yield* new LawComparisonFailed({
      message: `cannot compare the working tree with \`${reference}\``,
    });
  }

  return lawChanges(listed.stdout).map((change) => problemOf(change, reference));
});

// Approval belongs to the pull request. Outside one, as in a pre-commit hook, a law change is a
// notice, so an approved change can be committed before its pull request exists.
export const splitLawNotices = (
  problems: readonly Problem[],
  pullRequest: PullRequest | undefined,
): { readonly failing: Problem[]; readonly notices: Problem[] } => {
  if (pullRequest !== undefined) {
    return { failing: [...problems], notices: [] };
  }

  return {
    failing: problems.filter(({ rule }) => rule !== 'law-change'),
    notices: problems.filter(({ rule }) => rule === 'law-change'),
  };
};
