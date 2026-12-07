import { fileURLToPath } from 'node:url';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { completeProject } from './completeProject.ts';
import { runNode } from './runNode.ts';
import { spawnedTestTimeout } from './spawnedTestTimeout.ts';
import { writeProject } from './writeProject.ts';

it.effect(
  'stomme check exits 1 when a required file is missing',
  () =>
    Effect.gen(function* () {
      const { LICENSE: _removed, ...files } = completeProject;
      const entryPoint = fileURLToPath(new URL('../src/main.ts', import.meta.url));

      const root = yield* writeProject(files);
      const result = yield* runNode(entryPoint, ['check'], root);

      expect(result.stderr).toContain('LICENSE');
      expect(result.stderr).toContain('[required-part]');
      expect(result.exitCode).toBe(1);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
