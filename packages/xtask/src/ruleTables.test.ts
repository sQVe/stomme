import { createHash } from 'node:crypto';
import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { renderRuleTable } from '../../cli/src/rule/ruleTable.ts';
import { runOnDisk } from '../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { ruleTableFiles, writeRuleTables } from './ruleTables.ts';

const foundationTable = 'foundation/shared/rules.md';
const syncedTable = 'docs/stomme/shared/rules.md';
const syncRecord = 'docs/stomme/.sync-record.toml';
const staleHash = '0'.repeat(64);
const otherEntry = `"shared/coding.md" = "${'1'.repeat(64)}"`;

const recordWith = (entry: string) => `schema = 1\n\n[files]\n${otherEntry}\n${entry}\n`;

const staleRepository = {
  [foundationTable]: 'stale\n',
  [syncedTable]: 'stale\n',
  [syncRecord]: recordWith(`"shared/rules.md" = "${staleHash}"`),
};

const paths = [foundationTable, syncedTable, syncRecord];

// Runs the Effect in a repository with the files, then reads the three files it may write.
const textsAfter = <Value, Failure>(
  files: Readonly<Record<string, string>>,
  run: (root: string) => Effect.Effect<Value, Failure, FileSystem.FileSystem>,
) =>
  runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject(files);
      const outcome = yield* Effect.result(run(root));
      const reads = paths.map((path) => fileSystem.readFileString(join(root, path)));

      return { outcome, texts: yield* Effect.all(reads) };
    }),
  );

it('writeRuleTables writes the generated table to the foundation and to its synced copy', async () => {
  const { texts } = await textsAfter(staleRepository, writeRuleTables);

  expect(texts.slice(0, 2)).toEqual([renderRuleTable(), renderRuleTable()]);
});

it('writeRuleTables records the hash of the table and keeps the other record lines', async () => {
  const { texts } = await textsAfter(staleRepository, writeRuleTables);
  const hash = createHash('sha256').update(renderRuleTable()).digest('hex');

  expect(texts[2]).toBe(recordWith(`"shared/rules.md" = "${hash}"`));
});

it('writeRuleTables fails and writes nothing when the sync record has no entry for the table', async () => {
  const files = { ...staleRepository, [syncRecord]: recordWith('') };
  const { outcome, texts } = await textsAfter(files, writeRuleTables);

  expect(outcome).toMatchObject({
    _tag: 'Failure',
    failure: { _tag: 'SyncRecordWithoutRuleTable', path: syncRecord },
  });

  expect(texts).toEqual(['stale\n', 'stale\n', recordWith('')]);
});

it('ruleTableFiles names the three files without writing them', async () => {
  const { outcome, texts } = await textsAfter(staleRepository, ruleTableFiles);

  expect(outcome).toMatchObject({ _tag: 'Success', success: paths.map((path) => ({ path })) });
  expect(texts).toEqual(Object.values(staleRepository));
});
