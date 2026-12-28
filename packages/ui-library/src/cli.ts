#!/usr/bin/env node
import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { Console, Effect } from 'effect';

import { runCommand } from './command.ts';

const main = Effect.gen(function* () {
  const { exitCode, output, problems } = yield* runCommand(process.argv.slice(2));

  yield* Effect.forEach(output, (line) => Console.log(line), { discard: true });
  yield* Effect.forEach(problems, (line) => Console.error(line), { discard: true });

  yield* Effect.sync(() => {
    process.exitCode = exitCode;
  });
});

NodeRuntime.runMain(main.pipe(Effect.provide(NodeServices.layer)));
