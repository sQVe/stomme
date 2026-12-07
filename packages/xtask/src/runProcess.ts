import { Effect, Schema, Stream } from 'effect';
import type { PlatformError, Scope } from 'effect';
import type * as ChildProcess from 'effect/process/ChildProcess';
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

export const processOutputSchema = Schema.Struct({
  exitCode: Schema.Number,
  stdout: Schema.String,
  stderr: Schema.String,
});

export type ProcessOutput = typeof processOutputSchema.Type;

export const runProcess = Effect.fn('runProcess')(function* (
  command: ChildProcess.Command,
): Effect.fn.Return<ProcessOutput, PlatformError.PlatformError, ChildProcessSpawner | Scope.Scope> {
  const spawner = yield* ChildProcessSpawner;
  const child = yield* spawner.spawn(command);
  const stdout = child.stdout.pipe(Stream.decodeText(), Stream.mkString);
  const stderr = child.stderr.pipe(Stream.decodeText(), Stream.mkString);

  return yield* Effect.all(
    { exitCode: child.exitCode, stdout, stderr },
    { concurrency: 'unbounded' },
  );
});
