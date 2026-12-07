import { Config, Effect, Schema } from 'effect';
import type { PlatformError, Scope } from 'effect';
import * as ChildProcess from 'effect/process/ChildProcess';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { processOutputSchema, runProcess } from '../runProcess.ts';
import type { ProcessOutput } from '../runProcess.ts';

export interface OcrInstallation {
  readonly binary: string;
  readonly root: string;
  readonly home: string;
}

export const isolatedGitEnvironment = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

export class CommandFailed extends Schema.TaggedError<
  CommandFailed,
  { readonly brand: unique symbol }
>()('CommandFailed', {
  program: Schema.String,
  arguments: Schema.Array(Schema.String),
  output: processOutputSchema,
}) {}

const runChecked = Effect.fn('runChecked')(function* (
  program: string,
  commandArguments: readonly string[],
  options: ChildProcess.CommandOptions,
) {
  const output = yield* runProcess(ChildProcess.make(program, commandArguments, options));

  if (output.exitCode !== 0) {
    return yield* new CommandFailed({ program, arguments: commandArguments, output });
  }

  return output;
});

export const searchPath = Config.String('PATH').pipe(
  Config.withDefault('/usr/bin:/bin'),
  Effect.orDie,
);

const commitDate = '2020-01-01T00:00:00Z';

export const gitText = Effect.fn('gitText')(function* (
  folder: string,
  commandArguments: readonly string[],
): Effect.fn.Return<
  string,
  CommandFailed | PlatformError.PlatformError,
  ChildProcessSpawner | Scope.Scope
> {
  const path = yield* searchPath;

  const output = yield* runChecked('git', commandArguments, {
    cwd: folder,
    env: {
      ...isolatedGitEnvironment,
      PATH: path,
      GIT_AUTHOR_NAME: 'stomme',
      GIT_AUTHOR_EMAIL: 'stomme@example.com',
      GIT_COMMITTER_NAME: 'stomme',
      GIT_COMMITTER_EMAIL: 'stomme@example.com',
      GIT_AUTHOR_DATE: commitDate,
      GIT_COMMITTER_DATE: commitDate,
    },
  });

  return output.stdout.trim();
});

export const runOcr = Effect.fn('runOcr')(function* (
  installation: OcrInstallation,
  commandArguments: readonly string[],
): Effect.fn.Return<
  ProcessOutput,
  CommandFailed | PlatformError.PlatformError,
  ChildProcessSpawner | Scope.Scope
> {
  const path = yield* searchPath;

  return yield* runChecked(installation.binary, ['--color', 'never', ...commandArguments], {
    cwd: installation.root,
    env: {
      ...isolatedGitEnvironment,
      PATH: path,
      HOME: installation.home,
      XDG_CONFIG_HOME: installation.home,
      OCR_NO_UPDATE: '1',
    },
  });
});
