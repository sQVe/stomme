import { fileURLToPath } from 'node:url';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { runNode } from '../../cli/tests/runNode.ts';
import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';

it.effect(
  'xtask exits 1 for an unknown task',
  () =>
    Effect.gen(function* () {
      const entryPoint = fileURLToPath(new URL('../src/main.ts', import.meta.url));
      const result = yield* runNode(entryPoint, ['unknown-task']);

      expect(result.stderr).toContain('pnpm xtask rules');
      expect(result.exitCode).toBe(1);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
