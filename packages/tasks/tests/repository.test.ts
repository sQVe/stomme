import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Schema } from 'effect';

import { readToml } from '../../cli/src/config/text.ts';
import { checkPackageVersions, readManifests } from '../src/release/packageVersions.ts';
import { repositoryRoot } from '../src/repositoryRoot.ts';
import { ruleTableFiles } from '../src/ruleTables.ts';

const miseToolsSchema = Schema.Struct({ tools: Schema.Struct({ pnpm: Schema.String }) });

const packageManagerSchema = Schema.fromJsonString(
  Schema.Struct({ packageManager: Schema.String }),
);

it.effect(
  'the committed rules table, its synced copy, and the sync record equal what `pnpm task rules` writes',
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const files = yield* ruleTableFiles(repositoryRoot);

      const committed = yield* Effect.forEach(files, (file) =>
        fileSystem.readFileString(join(repositoryRoot, file.path)),
      );

      const stale = files
        .filter((file, index) => committed[index] !== file.text)
        .map((file) => file.path);

      expect(stale).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('every workspace manifest agrees with the mise pnpm pin', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const miseText = yield* fileSystem.readFileString(join(repositoryRoot, 'mise.toml'));
    const mise = readToml(miseText);

    if (mise.kind === 'broken') {
      throw new Error(mise.reasons.join('\n'));
    }

    const { tools } = yield* Schema.decodeUnknownEffect(miseToolsSchema)(mise.table);
    const manifests = yield* readManifests(repositoryRoot);
    const paths = ['package.json', ...manifests.map(({ path }) => path)];

    for (const path of paths) {
      const text = yield* fileSystem.readFileString(join(repositoryRoot, path));
      const manifest = yield* Schema.decodeEffect(packageManagerSchema)(text);

      expect(manifest.packageManager, path).toBe(`pnpm@${tools.pnpm}`);
    }
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'no pin in `packages.toml` is ahead of the version of its package in the repository',
  () =>
    Effect.gen(function* () {
      const result = yield* checkPackageVersions(repositoryRoot);

      expect(result).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
);
