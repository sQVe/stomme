import { fileURLToPath } from 'node:url';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { runNode } from '../../cli/tests/runNode.ts';
import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import { runProcess } from '../src/release/runProcess.ts';

const entryPoint = fileURLToPath(new URL('../src/main.ts', import.meta.url));

it.effect(
  'xtask exits 1 for an unknown task',
  () =>
    Effect.gen(function* () {
      const result = yield* runNode(entryPoint, ['unknown-task']);

      expect(result.stderr).toContain('pnpm xtask rules');
      expect(result.exitCode).toBe(1);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'xtask release-gate exits 1 with a message for a project folder whose bytes are not valid UTF-8',
  () =>
    Effect.gen(function* () {
      const commit = '0123456789abcdef0123456789abcdef01234567';
      const task = `release-gate --tarballs tarballs --commit ${commit}`;
      const script = `exec "$0" "$1" ${task} "$(printf 'bad\\377name')"`;

      const result = yield* runProcess('sh', ['-c', script, process.execPath, entryPoint], {
        cwd: process.cwd(),
      });

      expect(result).toEqual({
        exitCode: 1,
        output: 'xtask: the folder argument is not valid UTF-8\n',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
);
