import { execFile } from 'node:child_process';
import { join } from 'node:path';

import { Effect } from 'effect';
import { inject } from 'vitest';

export interface ProgramResult {
  readonly exitCode: number;
  readonly output: string;
  readonly problems: string;
}

const maxBuffer = 16 * 1024 * 1024;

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
      { cwd: join(consumer, project), maxBuffer },
      (error, output, problems) => {
        const exitCode = error === null ? 0 : error.code;

        // Without a code of its own, the program never started or something stopped it.
        const result =
          typeof exitCode === 'number'
            ? Effect.succeed({ exitCode, output, problems })
            : Effect.die(error);

        resume(result);
      },
    );

    return Effect.sync(() => {
      child.kill();
    });
  });
};
