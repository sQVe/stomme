import { Effect } from 'effect';
import type { FileSystem } from 'effect';

import { checkProject } from './checkProject.ts';
import type { Problem } from './problem.ts';

export interface CommandResult {
  readonly exitCode: number;
  readonly lines: readonly string[];
}

const usage = 'Usage: stomme check\n\nCheck the project in the current directory.';

export const formatProblem = (problem: Problem): string => {
  const location = problem.line === undefined ? problem.path : `${problem.path}:${problem.line}`;
  const key = problem.key === undefined ? '' : ` (key \`${problem.key}\`)`;

  return `${location}: ${problem.message}${key} [${problem.rule}]`;
};

const check = (root: string) =>
  checkProject(root).pipe(
    Effect.map((problems): CommandResult => {
      const lines = problems.map((problem) => `stomme: ${formatProblem(problem)}`);

      return { exitCode: problems.length === 0 ? 0 : 1, lines };
    }),
    Effect.catchTag('PlatformError', (error) =>
      Effect.succeed<CommandResult>({
        exitCode: 1,
        lines: [`stomme: could not check the project: ${error.message}`],
      }),
    ),
  );

// Returns what to print and the exit code, so only the entry point writes to the terminal.
export const runCommand = (
  commandArguments: readonly string[],
  root: string,
): Effect.Effect<CommandResult, never, FileSystem.FileSystem> => {
  const [command, ...rest] = commandArguments;

  if (command === 'check' && rest.length === 0) {
    return check(root);
  }

  return Effect.succeed({ exitCode: 1, lines: [usage] });
};
