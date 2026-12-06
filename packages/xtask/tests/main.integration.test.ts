import { fileURLToPath } from 'node:url';

import { expect, it } from 'vitest';

import { runNode } from '../../cli/tests/runNode.ts';
import { runOnDisk } from '../../cli/tests/runOnDisk.ts';

it('xtask exits 1 for an unknown task', async () => {
  const entryPoint = fileURLToPath(new URL('../src/main.ts', import.meta.url));
  const result = await runOnDisk(runNode(entryPoint, ['unknown-task']));

  expect(result.stderr).toContain('pnpm xtask rules');
  expect(result.exitCode).toBe(1);
});

it('xtask rejects arguments to ocr-smoke with the task usage', async () => {
  const entryPoint = fileURLToPath(new URL('../src/main.ts', import.meta.url));
  const result = await runOnDisk(runNode(entryPoint, ['ocr-smoke', '--extra']));

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toMatch(/^Usage: pnpm xtask ocr-smoke\s*$/);
});
