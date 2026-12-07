import { Effect, Stream } from 'effect';
import type { PlatformError } from 'effect';
import * as ChildProcess from 'effect/process/ChildProcess';
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

export interface ProcessResult {
  readonly exitCode: number;
  // Standard output and standard error, in the order the tool wrote them.
  readonly output: string;
}

export interface ProcessOptions {
  readonly cwd: string;
  // Added to the environment of this process. A variable set to undefined is removed.
  readonly env?: Readonly<Record<string, string | undefined>>;
}

// Runs a tool from its argument list and waits for it. A tool that cannot start fails.
export const runProcess = (
  executable: string,
  processArguments: readonly string[],
  { cwd, env = {} }: ProcessOptions,
): Effect.Effect<ProcessResult, PlatformError.PlatformError, ChildProcessSpawner> =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner;
    const command = ChildProcess.make(executable, processArguments, { cwd, env, extendEnv: true });
    const child = yield* spawner.spawn(command);
    const output = child.all.pipe(Stream.decodeText(), Stream.mkString);

    return yield* Effect.all({ exitCode: child.exitCode, output }, { concurrency: 'unbounded' });
  }).pipe(Effect.scoped);
