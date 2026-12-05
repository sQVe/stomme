import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, it } from 'vitest';

import { checkAdrs } from '../src/adr/adr.ts';
import { runOnDisk } from './runOnDisk.ts';

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));

it.each([
  { owner: 'stomme', root: '.', folder: 'docs/adr' },
  { owner: 'shared', root: 'foundation', folder: 'shared/adr' },
])('the $owner ADRs keep the ADR rules', async ({ root, folder }) => {
  expect(await runOnDisk(checkAdrs(join(repositoryRoot, root), folder))).toEqual([]);
});
