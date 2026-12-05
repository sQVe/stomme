import { NodeFileSystem } from '@effect/platform-node';
import { Effect } from 'effect';
import type { FileSystem, Scope } from 'effect';

// The scope closes when the Effect ends, which removes the temporary directories it made.
export const runOnDisk = <Value, Failure>(
  effect: Effect.Effect<Value, Failure, FileSystem.FileSystem | Scope.Scope>,
): Promise<Value> =>
  Effect.runPromise(effect.pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)));
