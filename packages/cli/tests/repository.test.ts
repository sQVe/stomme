import { join } from 'node:path';

import { expect, it } from 'vitest';

import { checkAdrs, hasAdrIndex } from '../src/adr/adr.ts';
import { checkProject } from '../src/checkProject.ts';
import { repositoryRoot } from './repositoryRoot.ts';
import { runOnDisk } from './runOnDisk.ts';

it('stomme passes its own check', async () => {
  expect(await runOnDisk(checkProject(repositoryRoot))).toEqual([]);
});

it('the shared ADRs keep the ADR rules', async () => {
  const foundation = join(repositoryRoot, 'foundation');

  expect(await runOnDisk(hasAdrIndex(foundation, 'shared/adr'))).toBe(true);
  expect(await runOnDisk(checkAdrs(foundation, 'shared/adr'))).toEqual([]);
});
