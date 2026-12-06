import { createHash } from 'node:crypto';
import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { writeProject } from '../../cli/tests/writeProject.ts';
import { renderRuleTable } from './ruleTable.ts';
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
const textsAfter = Effect.fn('textsAfter')(function* <Value, Failure>(
  files: Readonly<Record<string, string>>,
  run: (root: string) => Effect.Effect<Value, Failure, FileSystem.FileSystem>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* writeProject(files);
  const outcome = yield* run(root);

  const reads = paths.map((path) => fileSystem.readFileString(join(root, path)));
  const texts = yield* Effect.all(reads);

  return { outcome, texts };
});

it.effect(
  'writeRuleTables writes the generated table to the foundation and to its synced copy',
  () =>
    Effect.gen(function* () {
      const { texts } = yield* textsAfter(staleRepository, writeRuleTables);

      expect(texts.slice(0, 2)).toEqual([renderRuleTable(), renderRuleTable()]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('writeRuleTables records the hash of the table and keeps the other record lines', () =>
  Effect.gen(function* () {
    const { texts } = yield* textsAfter(staleRepository, writeRuleTables);
    const hash = createHash('sha256').update(renderRuleTable()).digest('hex');

    expect(texts[2]).toBe(recordWith(`"shared/rules.md" = "${hash}"`));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'writeRuleTables fails and writes nothing when the sync record has no entry for the table',
  () =>
    Effect.gen(function* () {
      const files = { ...staleRepository, [syncRecord]: recordWith('') };

      const { outcome: failure, texts } = yield* textsAfter(files, (root) =>
        Effect.flip(writeRuleTables(root)),
      );

      expect(failure).toMatchObject({ _tag: 'SyncRecordWithoutRuleTable', path: syncRecord });
      expect(texts).toEqual(['stale\n', 'stale\n', recordWith('')]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('ruleTableFiles names the three files without writing them', () =>
  Effect.gen(function* () {
    const { outcome: files, texts } = yield* textsAfter(staleRepository, ruleTableFiles);
    const expectedFiles = paths.map((path) => ({ path }));

    expect(files).toMatchObject(expectedFiles);
    expect(texts).toEqual(Object.values(staleRepository));
  }).pipe(Effect.provide(NodeServices.layer)),
);
