import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { completeProject } from './completeProject.ts';
import { readText } from './fileTree.ts';
import { repositoryRoot } from './repositoryRoot.ts';
import { runNode } from './runNode.ts';
import { spawnedTestTimeout } from './spawnedTestTimeout.ts';
import { writeProject } from './writeProject.ts';

const entryPoint = fileURLToPath(new URL('../src/main.ts', import.meta.url));

it.effect(
  'stomme sync starts without the Redis peer',
  () =>
    Effect.gen(function* () {
      const loader = new URL('./fixtures/rejectRedis.mjs', import.meta.url);
      const environment = { NODE_OPTIONS: `--import=${loader.href}` };

      const result = yield* Effect.flatMap(writeProject(completeProject), (root) =>
        runNode(entryPoint, ['sync'], root, environment),
      );

      expect(result).toEqual({ exitCode: 0, stderr: '', stdout: '' });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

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

it.effect(
  'stomme init pins the commit from STOMME_RELEASE_COMMIT in a project that stomme check accepts',
  () =>
    Effect.gen(function* () {
      const commit = '0123456789abcdef0123456789abcdef01234567';

      const { init, check, workflow } = yield* Effect.gen(function* () {
        const root = yield* writeProject({});
        const environment = { STOMME_RELEASE_COMMIT: commit };

        const initRun = yield* runNode(entryPoint, ['init', '--name', 'demo'], root, environment);
        const checkRun = yield* runNode(entryPoint, ['check'], root);
        const syncWorkflow = readText(root, '.github/workflows/sync-update.yml');
        const written = yield* Effect.orElseSucceed(syncWorkflow, () => '');

        return { init: initRun, check: checkRun, workflow: written };
      });

      expect(init).toEqual({ exitCode: 0, stderr: '', stdout: '' });
      expect(check).toEqual({ exitCode: 0, stderr: '', stdout: '' });
      expect(workflow).toContain(`sync-update.yml@${commit} # v`);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'stomme init refuses an empty STOMME_RELEASE_COMMIT and writes nothing',
  () =>
    Effect.gen(function* () {
      const { result, entries } = yield* Effect.gen(function* () {
        const root = yield* writeProject({});
        const fileSystem = yield* FileSystem.FileSystem;
        const environment = { STOMME_RELEASE_COMMIT: '' };
        const initRun = yield* runNode(entryPoint, ['init', '--name', 'demo'], root, environment);

        return { result: initRun, entries: yield* fileSystem.readDirectory(root) };
      });

      expect(result).toEqual({
        exitCode: 1,
        stderr: 'stomme: STOMME_RELEASE_COMMIT is empty [invalid-release-commit]\n',
        stdout: '',
      });

      expect(entries).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
