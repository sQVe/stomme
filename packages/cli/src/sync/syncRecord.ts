import { createHash } from 'node:crypto';

import { Result, Schema } from 'effect';
import { parse as parseToml, stringify as stringifyToml, TomlError } from 'smol-toml';
import type { TomlTable } from 'smol-toml';

import { syncedFolder } from '../config/configText.ts';
import { tomlTable } from '../tomlTable.ts';

export interface SyncRecord {
  readonly version: string;
  readonly agents: string | undefined;
  readonly files: Readonly<Record<string, string>>;
}

export type ParsedRecord =
  | { readonly kind: 'valid'; readonly record: SyncRecord }
  | { readonly kind: 'malformed'; readonly reason: string };

export const recordFile = '.sync-record.toml';

export const syncedPath = (key: string): string => `${syncedFolder}/${key}`;

export const recordPath = syncedPath(recordFile);

const recordSchemaVersion = 2n;

const sha256Hex = Schema.String.check(
  Schema.makeFilter((text) => /^[0-9a-f]{64}$/u.test(text), { expected: 'a SHA-256 hex digest' }),
);

const filesSchema = tomlTable.pipe(Schema.decodeTo(Schema.Record(Schema.String, sha256Hex)));

const recordSchema = Schema.Struct({
  schema: Schema.Literal(recordSchemaVersion),
  version: Schema.String,
  agents: Schema.optionalKey(sha256Hex),
  files: Schema.optionalKey(filesSchema),
});

const decode = Schema.decodeUnknownResult(recordSchema, { onExcessProperty: 'error' });

// A key names a file below the synced folder, so it must not climb out of it or name the record.
const isSafeKey = (key: string): boolean => {
  const parts = key.split('/');
  const hasUnsafePart = parts.some((part) => part === '' || part === '.' || part === '..');

  const hasUnsafeCharacter = /[\\\p{Cc}]/u.test(key);

  return !hasUnsafePart && !hasUnsafeCharacter && key !== recordFile;
};

export const contentHash = (content: string | Uint8Array): string =>
  createHash('sha256').update(content).digest('hex');

export const renderRecord = ({ version, agents, files }: SyncRecord): string => {
  const entries = Object.entries(files).toSorted(([left], [right]) => (left < right ? -1 : 1));
  const sortedFiles = Object.fromEntries(entries);

  return stringifyToml({
    schema: Number(recordSchemaVersion),
    version,
    ...(agents === undefined ? {} : { agents }),
    files: sortedFiles,
  });
};

const readTable = (text: string): Result.Result<TomlTable, string> => {
  try {
    return Result.succeed(parseToml(text, { integersAsBigInt: true }));
  } catch (error) {
    if (!(error instanceof TomlError)) {
      throw error;
    }

    const [summary = ''] = error.message.split('\n');

    return Result.fail(`is not valid TOML: ${summary}`);
  }
};

export const parseRecord = (text: string): ParsedRecord => {
  const table = readTable(text);

  if (Result.isFailure(table)) {
    return { kind: 'malformed', reason: table.failure };
  }

  if (table.success.schema === 1n) {
    return {
      kind: 'malformed',
      reason:
        'stomme 0.2 wrote this record. Delete it and the files it lists, then run the command again.',
    };
  }

  const decoded = decode(table.success);

  if (Result.isFailure(decoded)) {
    return {
      kind: 'malformed',
      reason: `does not match record schema ${recordSchemaVersion}: ${decoded.failure.message}`,
    };
  }

  const { version, agents, files = {} } = decoded.success;
  const unsafeKey = Object.keys(files).find((key) => !isSafeKey(key));

  if (unsafeKey !== undefined) {
    return { kind: 'malformed', reason: `names \`${unsafeKey}\`, which is not a synced file` };
  }

  return { kind: 'valid', record: { version, agents, files: { ...files } } };
};
