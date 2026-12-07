import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { completeProject } from './completeProject.ts';
import { repositoryRoot } from './repositoryRoot.ts';
import { runNode } from './runNode.ts';
import { spawnedTestTimeout } from './spawnedTestTimeout.ts';
import { writeProject } from './writeProject.ts';

const entryPoint = fileURLToPath(new URL('../src/main.ts', import.meta.url));

it.effect(
  'stomme check exits 1 when a required file is missing',
  () =>
    Effect.gen(function* () {
      const { LICENSE: _removed, ...files } = completeProject;

      const root = yield* writeProject(files);
      const result = yield* runNode(entryPoint, ['check'], root);

      expect(result.stderr).toContain('LICENSE');
      expect(result.stderr).toContain('[required-part]');
      expect(result.exitCode).toBe(1);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'stomme ocr-coverage prints the section on standard output and the status on standard error',
  () =>
    Effect.gen(function* () {
      const fixture = join(repositoryRoot, 'packages/cli/tests/fixtures/ocr-results/failed.json');
      const result = yield* runNode(entryPoint, ['ocr-coverage', fixture]);

      expect(result.stdout).toBe(
        [
          '### Review coverage',
          '',
          'The OCR review failed. OCR reviewed 0 of 1 selected file.',
          '',
          'Not reviewed:',
          '',
          '- `main.rs`: `provider`, `provider or subtask request failed`',
          '',
        ].join('\n'),
      );

      expect(result.stderr).toBe(
        [
          'stomme: OCR review failed: reviewed 0 of 1 selected file',
          'stomme: main.rs: not reviewed (provider: provider or subtask request failed)',
          '',
        ].join('\n'),
      );

      expect(result.exitCode).toBe(1);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'stomme ocr-coverage exits 2 for a partial review',
  () =>
    Effect.gen(function* () {
      const fixture = join(repositoryRoot, 'packages/cli/tests/fixtures/ocr-results/partial.json');
      const result = yield* runNode(entryPoint, ['ocr-coverage', fixture]);

      expect(result.exitCode).toBe(2);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
