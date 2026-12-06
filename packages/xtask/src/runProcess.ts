import { Effect, Stream } from 'effect';
import type { PlatformError, Scope } from 'effect';
import type * as ChildProcess from 'effect/process/ChildProcess';
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

export interface ProcessOutput {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export const runProcess = (
  command: ChildProcess.Command,
): Effect.Effect<ProcessOutput, PlatformError.PlatformError, ChildProcessSpawner | Scope.Scope> =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner;
    const child = yield* spawner.spawn(command);
    const stdout = child.stdout.pipe(Stream.decodeText(), Stream.mkString);
    const stderr = child.stderr.pipe(Stream.decodeText(), Stream.mkString);

    return yield* Effect.all(
      { exitCode: child.exitCode, stdout, stderr },
      { concurrency: 'unbounded' },
    );
  });
