import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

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
const run = Effect.fn('run')(function* (
  taskArguments: readonly string[],
  files: Readonly<Record<string, string>>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* writeProject(files);
  const result = yield* runTask(taskArguments, root);
  const table = yield* fileSystem.readFileString(join(root, foundationTable));

  return { result, table };
});

it.effect('runTask rules writes the rules table, exits 0, and prints nothing', () =>
  Effect.gen(function* () {
    const { result, table } = yield* run(['rules'], staleRepository);

    expect(result).toEqual({ exitCode: 0, lines: [] });
    expect(table).toBe(renderRuleTable());
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'runTask rules exits 1 and names the sync record when it has no entry for the table',
  () =>
    Effect.gen(function* () {
      const { result, table } = yield* run(['rules'], {
        ...staleRepository,
        [syncRecord]: '[files]\n',
      });

      expect(result.exitCode).toBe(1);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toContain(syncRecord);
      expect(table).toBe('stale\n');
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('runTask rules exits 1 and names the sync record when it cannot be read', () =>
  Effect.gen(function* () {
    const { [syncRecord]: _removed, ...rest } = staleRepository;
    const { result } = yield* run(['rules'], rest);

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain(syncRecord);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'no task', taskArguments: [] },
  { name: 'an unknown task', taskArguments: ['mutation'] },
  { name: 'an argument after rules', taskArguments: ['rules', '--check'] },
])('runTask exits 1 with the usage and writes nothing for $name', ({ taskArguments }) =>
  Effect.gen(function* () {
    const { result, table } = yield* run(taskArguments, staleRepository);

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain('xtask rules');
    expect(table).toBe('stale\n');
  }).pipe(Effect.provide(NodeServices.layer)),
);
