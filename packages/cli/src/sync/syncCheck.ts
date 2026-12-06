import { basename, join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { syncedFolder } from '../config/configText.ts';
import type { Config } from '../config/configText.ts';
import type { Problem } from '../problem.ts';
import type { Rule } from '../rule.ts';
import { agentsFile, renderBlock } from './agentsBlock.ts';
import { readFoundation, syncedSet } from './foundation.ts';
import type { Release } from './foundation.ts';
import { renderOcrRules } from './ocrRules.ts';
import {
  checkParents,
  entriesBelow,
  entryKind,
  isStagingName,
  readExistingText,
  readRecordAt,
} from './ownedFiles.ts';
import { findPackagePinProblems, manifestFile } from './packagePins.ts';
import { readProjectRules } from './projectRulesFile.ts';
import {
  findBlockProblem,
  findSyncedFileProblems,
  reportSyncedFileFinding,
  syncedPath,
} from './syncDrift.ts';
import type { FileState, OwnedState } from './syncDrift.ts';
import type { SyncedFile } from './syncedLinks.ts';
import { contentHash, recordFile } from './syncRecord.ts';
import type { SyncRecord } from './syncRecord.ts';
import { refusalMessage } from './syncRefusal.ts';
import type { SyncRefusal } from './syncRefusal.ts';

type Files<Value> = Effect.Effect<Value, PlatformError.PlatformError, FileSystem.FileSystem>;

type ReadRecord =
  | { readonly kind: 'read'; readonly record: SyncRecord }
  | { readonly kind: 'unreadable'; readonly problems: readonly Problem[] };

type ReadText =
  | { readonly kind: 'missing' }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'unreadable'; readonly problems: readonly Problem[] };

const recordPath = syncedPath(recordFile);

// What sync refuses to read or write is what the check reports, at the path sync names.
const refusalProblems = (rule: Rule, { refusal }: SyncRefusal): readonly Problem[] =>
  'problems' in refusal
    ? refusal.problems
    : [{ rule, path: refusal.path, message: refusalMessage(refusal) }];

const readRecord = (root: string): Files<ReadRecord> =>
  readRecordAt(root, recordPath).pipe(
    Effect.map((record): ReadRecord => {
      const message = 'is missing; run `stomme sync`';

      return record === undefined
        ? { kind: 'unreadable', problems: [{ rule: 'synced-files', path: recordPath, message }] }
        : { kind: 'read', record };
    }),
    Effect.catchTag('SyncRefusal', (refusal) =>
      Effect.succeed<ReadRecord>({
        kind: 'unreadable',
        problems: refusalProblems('synced-files', refusal),
      }),
    ),
  );

const readText = (root: string, path: string, rule: Rule): Files<ReadText> =>
  readExistingText(root, path).pipe(
    Effect.map((file): ReadText =>
      file === undefined ? { kind: 'missing' } : { kind: 'text', text: file.text },
    ),
    Effect.catchTag('SyncRefusal', (refusal) =>
      Effect.succeed<ReadText>({ kind: 'unreadable', problems: refusalProblems(rule, refusal) }),
    ),
  );

const fileState = (root: string, key: string): Files<FileState> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = syncedPath(key);

    const isReachable = yield* checkParents(root, path).pipe(
      Effect.as(true),
      Effect.catchTag('SyncRefusal', () => Effect.succeed(false)),
    );

    if (!isReachable) {
      return { kind: 'unreachable' };
    }

    const kind = yield* entryKind(join(root, path));

    if (kind === 'missing') {
      return { kind: 'missing' };
    }

    if (kind !== 'file') {
      return { kind: 'not-a-file' };
    }

    return { kind: 'file', hash: contentHash(yield* fileSystem.readFile(join(root, path))) };
  });

const ownedState = (root: string, { key, content }: SyncedFile): Files<OwnedState> =>
  Effect.map(fileState(root, key), (state) => ({ key, expected: contentHash(content), state }));

const droppedStates = (root: string, files: readonly SyncedFile[], record: SyncRecord) => {
  const owned = new Set(files.map(({ key }) => key));

  const dropped = Object.entries(record.files)
    .filter(([key]) => !owned.has(key))
    .toSorted(([left], [right]) => (left < right ? -1 : 1));

  const states = dropped.map(([key, recorded]) =>
    Effect.map(fileState(root, key), (state) => ({ key, state, recorded })),
  );

  return Effect.all(states);
};

const syncedFileProblems = (
  root: string,
  config: Config,
  { foundation: foundationFolder, version }: Release,
  record: SyncRecord,
): Files<readonly Problem[]> =>
  Effect.gen(function* () {
    const foundation = yield* readFoundation(foundationFolder);
    const projectRules = yield* readProjectRules(root);
    const guides = syncedSet(foundation, config.layers);
    const ocrFiles = renderOcrRules(foundation, config, projectRules);
    const files = [...guides, ...ocrFiles];

    const owned = yield* Effect.all(files.map((file) => ownedState(root, file)));
    const dropped = yield* droppedStates(root, files, record);
    const entries = yield* entriesBelow(root, syncedFolder);

    const present = entries
      .filter(({ path, kind }) => kind !== 'file' || !isStagingName(basename(path)))
      .map(({ path }) => path.slice(syncedFolder.length + 1));

    const findings = findSyncedFileProblems(record, version, { owned, dropped, present });

    return findings.map(reportSyncedFileFinding);
  }).pipe(
    Effect.catchTag('SyncRefusal', (refusal) =>
      Effect.succeed(refusalProblems('synced-files', refusal)),
    ),
  );

const blockProblems = (
  root: string,
  { layers, fullCheck }: Config,
  record: SyncRecord | undefined,
): Files<readonly Problem[]> =>
  Effect.gen(function* () {
    const read = yield* readText(root, agentsFile, 'agents-block');

    if (read.kind === 'missing') {
      return [];
    }

    if (read.kind === 'unreadable') {
      return read.problems;
    }

    const message = findBlockProblem(read.text, renderBlock({ layers, fullCheck }), record);

    return message === undefined ? [] : [{ rule: 'agents-block', path: agentsFile, message }];
  });

// Reports what `stomme sync` would change or refuse in the synced folder and the managed block.
// Without a readable record, the synced files are not compared: `stomme sync` writes the record
// and names each file it refuses.
export const checkSynced = (
  root: string,
  config: Config,
  release: Release,
): Effect.Effect<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const read = yield* readRecord(root);

    if (read.kind === 'unreadable') {
      return [...read.problems, ...(yield* blockProblems(root, config, undefined))];
    }

    const syncedProblems = yield* syncedFileProblems(root, config, release, read.record);
    const agentsProblems = yield* blockProblems(root, config, read.record);

    return [...syncedProblems, ...agentsProblems];
  });

export const checkPackagePins = (
  root: string,
  packagePins: Readonly<Record<string, string>>,
): Effect.Effect<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const read = yield* readText(root, manifestFile, 'package-pin');

    if (read.kind === 'missing') {
      return [];
    }

    if (read.kind === 'unreadable') {
      return [...read.problems];
    }

    return findPackagePinProblems(read.text, packagePins).map((message) => ({
      rule: 'package-pin',
      path: manifestFile,
      message,
    }));
  });
