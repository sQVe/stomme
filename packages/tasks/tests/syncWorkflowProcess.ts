import { Effect, Stream } from 'effect';
import type { PlatformError, Scope } from 'effect';
import * as ChildProcess from 'effect/process/ChildProcess';
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { searchPath } from '../src/ocrSmoke/process.ts';

interface ProcessResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

type Environment = Readonly<Record<string, string>>;

export const runWorkflowProcess = Effect.fn('runWorkflowProcess')(function* (
  directory: string,
  program: string,
  argumentsList: readonly string[],
  environment: Environment = {},
): Effect.fn.Return<ProcessResult, PlatformError.PlatformError, ChildProcessSpawner | Scope.Scope> {
  const spawner = yield* ChildProcessSpawner;

  const command = ChildProcess.make(program, argumentsList, {
    cwd: directory,
    env: {
      PATH: yield* searchPath,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_ALLOW_PROTOCOL: 'file',
      GIT_TERMINAL_PROMPT: '0',
      GIT_AUTHOR_NAME: 'stomme test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'stomme test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      ...environment,
    },
    extendEnv: false,
  });

  const child = yield* spawner.spawn(command);
  const stdout = child.stdout.pipe(Stream.decodeText(), Stream.mkString);
  const stderr = child.stderr.pipe(Stream.decodeText(), Stream.mkString);

  return yield* Effect.all(
    { exitCode: child.exitCode, stdout, stderr },
    { concurrency: 'unbounded' },
  );
});

export const git = Effect.fn('git')(function* (
  directory: string,
  argumentsList: readonly string[],
  environment?: Environment,
): Effect.fn.Return<string, PlatformError.PlatformError, ChildProcessSpawner | Scope.Scope> {
  const result = yield* runWorkflowProcess(directory, 'git', argumentsList, environment);

  if (result.exitCode !== 0) {
    throw new Error(`git ${argumentsList.join(' ')} failed: ${result.stderr}`);
  }

  return result.stdout.trimEnd();
});

export const runScript = (
  directory: string,
  script: string,
  environment: Environment,
): Effect.Effect<ProcessResult, PlatformError.PlatformError, ChildProcessSpawner | Scope.Scope> =>
  runWorkflowProcess(directory, 'bash', ['--noprofile', '--norc', '-e', '-c', script], environment);
