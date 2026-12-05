import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../cli/tests/runOnDisk.ts';
import { repositoryRoot } from '../src/repositoryRoot.ts';
import { ruleTableFiles } from '../src/ruleTables.ts';

it('the committed rules table, its synced copy, and the sync record equal what `pnpm xtask rules` writes', async () => {
  const stale = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const files = yield* ruleTableFiles(repositoryRoot);
      const reads = files.map((file) => fileSystem.readFileString(join(repositoryRoot, file.path)));
      const committed = yield* Effect.all(reads);

      return files.filter((file, index) => committed[index] !== file.text).map((file) => file.path);
    }),
  );

  expect(stale).toEqual([]);
});
