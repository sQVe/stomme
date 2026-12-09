import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { ConfigProvider, Console, Effect, Layer } from 'effect';

import { repositoryRoot } from './repositoryRoot.ts';
import { runTask } from './task.ts';

const main = Effect.gen(function* () {
  const result = yield* runTask(process.argv.slice(2), repositoryRoot);

  yield* Effect.forEach(result.outputLines ?? [], (line) => Console.log(line), { discard: true });
  yield* Effect.forEach(result.lines, (line) => Console.error(line), { discard: true });

  yield* Effect.sync(() => {
    process.exitCode = result.exitCode;
  });
});

const environment = ConfigProvider.fromEnv({ preserveEmptyStrings: true });
const services = Layer.merge(NodeServices.layer, ConfigProvider.layer(environment));

NodeRuntime.runMain(main.pipe(Effect.scoped, Effect.provide(services)));
