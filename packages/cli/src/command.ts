import { resolve } from 'node:path';

import { Effect } from 'effect';
import type { FileSystem, PlatformError, Schema } from 'effect';

import { checkProject } from './checkProject.ts';
import type { Problem } from './problem.ts';
import { readRelease } from './sync/foundation.ts';
import { writeGuides } from './sync/guides.ts';
import { syncProject } from './sync/sync.ts';
import type { RefusalReason, SyncRefusal } from './sync/syncRefusal.ts';

export interface CommandResult {
  readonly exitCode: number;
  readonly lines: readonly string[];
}

const usage = [
  'Usage: stomme <check|sync|guides <dir>>',
  '',
  'stomme check        Check the project in the current directory.',
  'stomme sync         Write the shared guides and the managed AGENTS.md block.',
  'stomme guides <dir> Write every guide to a folder, with no project needed.',
].join('\n');

export const formatProblem = (problem: Problem): string => {
  const location = problem.line === undefined ? problem.path : `${problem.path}:${problem.line}`;
  const key = problem.key === undefined ? '' : ` (key \`${problem.key}\`)`;

  return `${location}: ${problem.message}${key} [${problem.rule}]`;
};

const refusalMessages: Readonly<Record<RefusalReason, (detail: string) => string>> = {
  'block-link': (target) => `the managed block links to \`${target}\`, which does not exist`,
  'block-markers': (problem) => `has a ${problem}; keep one start and one end marker`,
  'broken-installation': (reasons) => reasons,
  'broken-link': (target) => `links to \`${target}\`, which is not in the synced set`,
  edited: () => 'differs from the synced text; undo the edit or remove the file',
  'extra-file': () => 'is not owned by stomme; remove it',
  'malformed-record': (reason) => `is not a valid sync record: ${reason}`,
  'no-stomme': (reason) => reason,
  'not-a-directory': () => 'is not a directory',
  'not-a-file': () => 'is not a regular file',
  'package-manifest': (reason) => reason,
  'symbolic-link': () => 'is a symbolic link; synced files must stay inside the folder',
};

const formatRefusal = ({ reason, path, detail }: SyncRefusal): string =>
  `stomme: ${path}: ${refusalMessages[reason](detail)} [${reason}]`;

const failed = (lines: readonly string[]): CommandResult => ({ exitCode: 1, lines });

const check = (root: string) =>
  checkProject(root).pipe(
    Effect.map((problems): CommandResult => {
      const lines = problems.map((problem) => `stomme: ${formatProblem(problem)}`);

      return { exitCode: problems.length === 0 ? 0 : 1, lines };
    }),
    Effect.catchTag('PlatformError', (error) =>
      Effect.succeed(failed([`stomme: could not check the project: ${error.message}`])),
    ),
  );

const write = (
  action: string,
  effect: Effect.Effect<
    void,
    SyncRefusal | PlatformError.PlatformError | Schema.SchemaError,
    FileSystem.FileSystem
  >,
) =>
  effect.pipe(
    Effect.as<CommandResult>({ exitCode: 0, lines: [] }),
    Effect.catchTag('SyncRefusal', (refusal) => Effect.succeed(failed([formatRefusal(refusal)]))),
    Effect.catch((error) =>
      Effect.succeed(failed([`stomme: could not ${action}: ${error.message}`])),
    ),
  );

const sync = (root: string) =>
  write(
    'sync the project',
    readRelease.pipe(Effect.flatMap((release) => syncProject(root, release))),
  );

const guides = (directory: string) =>
  write(
    'write the guides',
    readRelease.pipe(Effect.flatMap((release) => writeGuides(directory, release))),
  );

// Returns what to print and the exit code, so only the entry point writes to the terminal.
export const runCommand = (
  commandArguments: readonly string[],
  root: string,
): Effect.Effect<CommandResult, never, FileSystem.FileSystem> => {
  const [command, ...rest] = commandArguments;
  const [directory = ''] = rest;

  if (command === 'check' && rest.length === 0) {
    return check(root);
  }

  if (command === 'sync' && rest.length === 0) {
    return sync(root);
  }

  const namesOneFolder = rest.length === 1 && directory !== '';

  if (command === 'guides' && namesOneFolder) {
    return guides(resolve(root, directory));
  }

  return Effect.succeed(failed([usage]));
};
