#!/usr/bin/env node
import * as NodeChildProcessSpawner from '@effect/platform-node/NodeChildProcessSpawner';
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem';
import * as NodePath from '@effect/platform-node/NodePath';
import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import { ConfigProvider, Console, Effect, Layer } from 'effect';

import { runCommand } from './command.ts';
import { directoryEntriesLayer } from './init/directoryEntries.ts';

const main = Effect.gen(function* () {
  const result = yield* runCommand(process.argv.slice(2), process.cwd());

  yield* Effect.forEach(result.outputLines ?? [], (line) => Console.log(line), { discard: true });
  yield* Effect.forEach(result.lines, (line) => Console.error(line), { discard: true });

  yield* Effect.sync(() => {
    process.exitCode = result.exitCode;
  });
});

const environment = ConfigProvider.layer(ConfigProvider.fromEnv({ preserveEmptyStrings: true }));
const fileSystem = NodeFileSystem.layer;

const spawner = NodeChildProcessSpawner.layer.pipe(
  Layer.provide(Layer.merge(fileSystem, NodePath.layer)),
);

const services = Layer.mergeAll(fileSystem, spawner, directoryEntriesLayer, environment);

NodeRuntime.runMain(main.pipe(Effect.provide(services)));
