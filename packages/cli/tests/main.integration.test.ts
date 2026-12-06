import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { completeProject } from './completeProject.ts';
import { readText } from './fileTree.ts';
import { repositoryRoot } from './repositoryRoot.ts';
import { runNode } from './runNode.ts';
import { runOnDisk } from './runOnDisk.ts';
import { writeProject } from './writeProject.ts';

const entryPoint = fileURLToPath(new URL('../src/main.ts', import.meta.url));

it('stomme check exits 1 when a required file is missing', async () => {
  const { LICENSE: _removed, ...files } = completeProject;

  const result = await runOnDisk(
    Effect.flatMap(writeProject(files), (root) => runNode(entryPoint, ['check'], root)),
  );

  expect(result.stderr).toContain('LICENSE');
  expect(result.stderr).toContain('[required-part]');
  expect(result.exitCode).toBe(1);
});

it('stomme ocr-coverage prints the section on standard output and the status on standard error', async () => {
  const fixture = join(repositoryRoot, 'packages/cli/tests/fixtures/ocr-results/failed.json');
  const result = await runOnDisk(runNode(entryPoint, ['ocr-coverage', fixture]));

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
});

it('stomme ocr-coverage exits 2 for a partial review', async () => {
  const fixture = join(repositoryRoot, 'packages/cli/tests/fixtures/ocr-results/partial.json');
  const result = await runOnDisk(runNode(entryPoint, ['ocr-coverage', fixture]));

  expect(result.exitCode).toBe(2);
});

it('stomme init pins the commit from STOMME_RELEASE_COMMIT in a project that stomme check accepts', async () => {
  const commit = '0123456789abcdef0123456789abcdef01234567';

  const { init, check, workflow } = await runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject({});
      const environment = { STOMME_RELEASE_COMMIT: commit };

      const initRun = yield* runNode(entryPoint, ['init', '--name', 'demo'], root, environment);
      const checkRun = yield* runNode(entryPoint, ['check'], root);
      const syncWorkflow = readText(root, '.github/workflows/sync-update.yml');
      const written = yield* Effect.orElseSucceed(syncWorkflow, () => '');

      return { init: initRun, check: checkRun, workflow: written };
    }),
  );

  expect(init).toEqual({ exitCode: 0, stderr: '', stdout: '' });
  expect(check).toEqual({ exitCode: 0, stderr: '', stdout: '' });
  expect(workflow).toContain(`sync-update.yml@${commit} # v`);
});

it('stomme init refuses an empty STOMME_RELEASE_COMMIT and writes nothing', async () => {
  const { result, entries } = await runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject({});
      const fileSystem = yield* FileSystem.FileSystem;
      const environment = { STOMME_RELEASE_COMMIT: '' };
      const initRun = yield* runNode(entryPoint, ['init', '--name', 'demo'], root, environment);

      return { result: initRun, entries: yield* fileSystem.readDirectory(root) };
    }),
  );

  expect(result).toEqual({
    exitCode: 1,
    stderr: 'stomme: STOMME_RELEASE_COMMIT is empty [invalid-release-commit]\n',
    stdout: '',
  });

  expect(entries).toEqual([]);
});
