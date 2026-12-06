import { Effect, Stream } from 'effect';
import type { PlatformError, Scope } from 'effect';
import * as ChildProcess from 'effect/process/ChildProcess';
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

export const runNode = (
  entryPoint: string,
  commandArguments: readonly string[],
  workingDirectory?: string,
  environment: Readonly<Record<string, string>> = {},
): Effect.Effect<
  { exitCode: number; stderr: string; stdout: string },
  PlatformError.PlatformError,
  ChildProcessSpawner | Scope.Scope
> =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner;

    const command = ChildProcess.make(process.execPath, [entryPoint, ...commandArguments], {
      cwd: workingDirectory,
      env: environment,
      extendEnv: true,
    });

    const child = yield* spawner.spawn(command);
    const stderr = child.stderr.pipe(Stream.decodeText(), Stream.mkString);
    const stdout = child.stdout.pipe(Stream.decodeText(), Stream.mkString);

    return yield* Effect.all(
      { exitCode: child.exitCode, stderr, stdout },
      { concurrency: 'unbounded' },
    );
  });
