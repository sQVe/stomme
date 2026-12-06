import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { renderRuleTable } from './ruleTable.ts';
import { runTask } from './task.ts';

const foundationTable = 'foundation/shared/rules.md';
const syncRecord = 'docs/stomme/.sync-record.toml';

const staleRepository = {
  [foundationTable]: 'stale\n',
  'docs/stomme/shared/rules.md': 'stale\n',
  [syncRecord]: `[files]\n"shared/rules.md" = "${'0'.repeat(64)}"\n`,
};

// Runs the task in a repository with the files, then reads the rules table.
const run = (taskArguments: readonly string[], files: Readonly<Record<string, string>>) =>
  runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject(files);
      const result = yield* runTask(taskArguments, root);
      const table = yield* fileSystem.readFileString(join(root, foundationTable));

      return { result, table };
    }),
  );

it('runTask rules writes the rules table, exits 0, and prints nothing', async () => {
  const { result, table } = await run(['rules'], staleRepository);

  expect(result).toEqual({ exitCode: 0, lines: [] });
  expect(table).toBe(renderRuleTable());
});

it('runTask rules exits 1 and names the sync record when it has no entry for the table', async () => {
  const { result, table } = await run(['rules'], { ...staleRepository, [syncRecord]: '[files]\n' });

  expect(result.exitCode).toBe(1);
  expect(result.lines).toHaveLength(1);
  expect(result.lines[0]).toContain(syncRecord);
  expect(table).toBe('stale\n');
});

it('runTask rules exits 1 and names the sync record when it cannot be read', async () => {
  const { [syncRecord]: _removed, ...rest } = staleRepository;
  const { result } = await run(['rules'], rest);

  expect(result.exitCode).toBe(1);
  expect(result.lines).toHaveLength(1);
  expect(result.lines[0]).toContain(syncRecord);
});

it.each([
  { name: 'no task', taskArguments: [] },
  { name: 'an unknown task', taskArguments: ['mutation'] },
  { name: 'an argument after rules', taskArguments: ['rules', '--check'] },
  { name: 'an argument after ocr-smoke', taskArguments: ['ocr-smoke', '--extra'] },
])('runTask exits 1 with the usage and writes nothing for $name', async ({ taskArguments }) => {
  const { result, table } = await run(taskArguments, staleRepository);

  expect(result.exitCode).toBe(1);
  expect(result.lines).toHaveLength(1);
  expect(result.lines[0]).toContain('xtask rules');
  expect(table).toBe('stale\n');
});
