import { NodeServices } from '@effect/platform-node';
import { Effect, Layer } from 'effect';
import type { Scope } from 'effect';

import { directoryEntriesLayer } from '../src/init/directoryEntries.ts';
import type { DirectoryEntries } from '../src/init/directoryEntries.ts';

const services = Layer.merge(NodeServices.layer, directoryEntriesLayer);

// The scope closes when the Effect ends, which removes the temporary directories it made.
export const runOnDisk = <Value, Failure>(
  effect: Effect.Effect<Value, Failure, NodeServices.NodeServices | DirectoryEntries | Scope.Scope>,
): Promise<Value> => Effect.runPromise(effect.pipe(Effect.scoped, Effect.provide(services)));
