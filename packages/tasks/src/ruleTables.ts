import { join } from 'node:path';

import { Effect, FileSystem, Schema } from 'effect';
import type { PlatformError } from 'effect';

import { renderRuleTable } from './ruleTable.ts';

export interface RepositoryFile {
  readonly path: string;
  readonly text: string;
}

export class SyncRecordWithoutRuleTable extends Schema.TaggedError<
  SyncRecordWithoutRuleTable,
  { readonly brand: unique symbol }
>()('SyncRecordWithoutRuleTable', { path: Schema.String }) {}

const foundationTable = 'foundation/shared/rules.md';
const syncedTable = 'docs/stomme/shared/rules.md';
const syncRecord = 'docs/stomme/.sync-record.toml';
const recordEntry = /^"shared\/rules\.md" = "[0-9a-f]{64}"$/mu;

const sha256 = (text: string) =>
  Effect.promise(async () => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));

    return Buffer.from(digest).toString('hex');
  });

// The rules table, its synced copy, and the sync record that holds the hash of the copy.
export const ruleTableFiles = Effect.fn('ruleTableFiles')(function* (
  root: string,
): Effect.fn.Return<
  readonly RepositoryFile[],
  PlatformError.PlatformError | SyncRecordWithoutRuleTable,
  FileSystem.FileSystem
> {
  const fileSystem = yield* FileSystem.FileSystem;
  const table = renderRuleTable();
  const record = yield* fileSystem.readFileString(join(root, syncRecord));

  if (!recordEntry.test(record)) {
    return yield* new SyncRecordWithoutRuleTable({ path: syncRecord });
  }

  const entry = `"shared/rules.md" = "${yield* sha256(table)}"`;

  return [
    { path: foundationTable, text: table },
    { path: syncedTable, text: table },
    { path: syncRecord, text: record.replace(recordEntry, entry) },
  ];
});

export const writeRuleTables = Effect.fn('writeRuleTables')(function* (
  root: string,
): Effect.fn.Return<
  void,
  PlatformError.PlatformError | SyncRecordWithoutRuleTable,
  FileSystem.FileSystem
> {
  const fileSystem = yield* FileSystem.FileSystem;
  const files = yield* ruleTableFiles(root);

  for (const file of files) {
    yield* fileSystem.writeFileString(join(root, file.path), file.text);
  }
});
