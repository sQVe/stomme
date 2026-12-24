import { Effect, Stream } from 'effect';
import type { PlatformError } from 'effect';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';

export interface GitOutput {
  readonly exitCode: number;
  readonly stdout: string;
}

// Runs `git` in the folder and collects its standard output while it runs, so a full pipe cannot
// block it. Standard error is drained and dropped.
export const runGit = Effect.fn('runGit')(function* (
  folder: string,
  gitArguments: readonly string[],
): Effect.fn.Return<
  GitOutput,
  PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
> {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const command = ChildProcess.make('git', gitArguments, { cwd: folder });

  return yield* Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* spawner.spawn(command);

      const [stdout, exitCode] = yield* Effect.all(
        [
          Stream.mkString(Stream.decodeText(Stream.drainFork(handle.stdout, handle.stderr))),
          handle.exitCode,
        ],
        { concurrency: 'unbounded' },
      );

      return { exitCode: Number(exitCode), stdout };
    }),
  );
});
