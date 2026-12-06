import { Config, Data, Effect } from 'effect';
import type { PlatformError, Scope } from 'effect';
import * as ChildProcess from 'effect/process/ChildProcess';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { runProcess } from '../runProcess.ts';
import type { ProcessOutput } from '../runProcess.ts';

export interface OcrInstallation {
  readonly binary: string;
  readonly root: string;
  readonly home: string;
}

export const isolatedGitEnvironment = {
  GIT_ALTERNATE_OBJECT_DIRECTORIES: undefined,
  GIT_CEILING_DIRECTORIES: undefined,
  GIT_COMMON_DIR: undefined,
  GIT_CONFIG: undefined,
  GIT_CONFIG_COUNT: undefined,
  GIT_CONFIG_PARAMETERS: undefined,
  GIT_DIR: undefined,
  GIT_DISCOVERY_ACROSS_FILESYSTEM: undefined,
  GIT_GRAFT_FILE: undefined,
  GIT_IMPLICIT_WORK_TREE: undefined,
  GIT_INDEX_FILE: undefined,
  GIT_NAMESPACE: undefined,
  GIT_NO_REPLACE_OBJECTS: undefined,
  GIT_OBJECT_DIRECTORY: undefined,
  GIT_PREFIX: undefined,
  GIT_REPLACE_REF_BASE: undefined,
  GIT_SHALLOW_FILE: undefined,
  GIT_WORK_TREE: undefined,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

export class CommandFailed extends Data.TaggedError('CommandFailed')<{
  readonly program: string;
  readonly arguments: readonly string[];
  readonly output: ProcessOutput;
}> {}

const runChecked = (
  program: string,
  commandArguments: readonly string[],
  options: ChildProcess.CommandOptions,
) =>
  Effect.gen(function* () {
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

export const gitText = (
  folder: string,
  commandArguments: readonly string[],
): Effect.Effect<
  string,
  CommandFailed | PlatformError.PlatformError,
  ChildProcessSpawner | Scope.Scope
> =>
  runChecked('git', commandArguments, {
    cwd: folder,
    extendEnv: true,
    env: {
      ...isolatedGitEnvironment,
      GIT_AUTHOR_NAME: 'stomme',
      GIT_AUTHOR_EMAIL: 'stomme@example.com',
      GIT_COMMITTER_NAME: 'stomme',
      GIT_COMMITTER_EMAIL: 'stomme@example.com',
      GIT_AUTHOR_DATE: commitDate,
      GIT_COMMITTER_DATE: commitDate,
    },
  }).pipe(Effect.map((output) => output.stdout.trim()));

export const runOcr = (
  installation: OcrInstallation,
  commandArguments: readonly string[],
): Effect.Effect<
  ProcessOutput,
  CommandFailed | PlatformError.PlatformError,
  ChildProcessSpawner | Scope.Scope
> =>
  Effect.gen(function* () {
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
