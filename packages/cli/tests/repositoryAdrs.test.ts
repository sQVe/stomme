import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { checkAdrs } from '../src/adr/adr.ts';
import { runOnDisk } from './runOnDisk.ts';

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));

it.each([
  { owner: 'stomme', root: '.', folder: 'docs/adr' },
  { owner: 'shared', root: 'foundation', folder: 'shared/adr' },
])('the $owner ADRs keep the ADR rules', async ({ root, folder }) => {
  const projectRoot = join(repositoryRoot, root);

  const indexExists = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      return yield* fileSystem.exists(join(projectRoot, folder, 'README.md'));
    }),
  );

  expect(indexExists).toBe(true);
  expect(await runOnDisk(checkAdrs(projectRoot, folder))).toEqual([]);
});
