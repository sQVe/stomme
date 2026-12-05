import { fileURLToPath } from 'node:url';

import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { completeProject } from '../tests/completeProject.ts';
import { runNode } from '../tests/runNode.ts';
import { runOnDisk } from '../tests/runOnDisk.ts';
import { writeProject } from '../tests/writeProject.ts';

it('stomme check exits 1 when a required file is missing', async () => {
  const { LICENSE: _removed, ...files } = completeProject;
  const entryPoint = fileURLToPath(new URL('./main.ts', import.meta.url));

  const result = await runOnDisk(
    Effect.flatMap(writeProject(files), (root) => runNode(entryPoint, ['check'], root)),
  );

  expect(result.stderr).toContain('LICENSE');
  expect(result.stderr).toContain('[required-part]');
  expect(result.exitCode).toBe(1);
});
