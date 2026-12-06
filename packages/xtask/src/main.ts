import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { Console, Effect } from 'effect';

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

NodeRuntime.runMain(main.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));
