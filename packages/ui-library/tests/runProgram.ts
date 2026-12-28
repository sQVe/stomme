import { execFile } from 'node:child_process';
import { join } from 'node:path';

import { Effect } from 'effect';
import { inject } from 'vitest';

export interface ProgramResult {
  readonly exitCode: number;
  readonly output: string;
  readonly problems: string;
}

/** Runs a program of the installed packages, from one of the projects that use them. */
export const runProgram = (
  name: 'stomme-ui-library' | 'tsc',
  words: readonly string[],
  project = '.',
): Effect.Effect<ProgramResult> => {
  const consumer = inject('consumer');
  const program = join(consumer, 'node_modules/.bin', name);

  return Effect.callback<ProgramResult>((resume) => {
    const child = execFile(
      program,
      [...words],
      { cwd: join(consumer, project) },
      (_, output, problems) => {
        resume(Effect.succeed({ exitCode: child.exitCode ?? -1, output, problems }));
      },
    );

    return Effect.sync(() => {
      child.kill();
    });
  });
};
