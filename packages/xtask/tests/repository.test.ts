import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { checkPackageVersions } from '../src/release/packageVersions.ts';
import { repositoryRoot } from '../src/repositoryRoot.ts';
import { ruleTableFiles } from '../src/ruleTables.ts';

it.effect(
  'the committed rules table, its synced copy, and the sync record equal what `pnpm xtask rules` writes',
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const files = yield* ruleTableFiles(repositoryRoot);
      const reads = files.map((file) => fileSystem.readFileString(join(repositoryRoot, file.path)));
      const committed = yield* Effect.all(reads);

      const stale = files
        .filter((file, index) => committed[index] !== file.text)
        .map((file) => file.path);

      expect(stale).toEqual([]);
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
