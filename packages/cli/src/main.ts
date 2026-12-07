#!/usr/bin/env node
import { NodeFileSystem, NodeRuntime } from '@effect/platform-node';
import { Console, Effect } from 'effect';

import { runCommand } from './command.ts';

const main = Effect.gen(function* () {
  const result = yield* runCommand(process.argv.slice(2), process.cwd());

  yield* Effect.forEach(result.outputLines ?? [], (line) => Console.log(line), { discard: true });
  yield* Effect.forEach(result.lines, (line) => Console.error(line), { discard: true });

  yield* Effect.sync(() => {
    process.exitCode = result.exitCode;
  });
});

NodeRuntime.runMain(main.pipe(Effect.provide(NodeFileSystem.layer)));
