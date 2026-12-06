import { basename, join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { syncedFolder } from '../config/configText.ts';
import type { Config } from '../config/configText.ts';
import { entryKind } from '../pathKind.ts';
import type { Problem } from '../problem.ts';
import type { Rule } from '../rule.ts';
import { agentsFile, findBlock, renderBlock } from './agentsBlock.ts';
import { checkBlockLinks } from './agentsBlockLinks.ts';
import { readFoundation, syncedSet } from './foundation.ts';
import type { Foundation, Release } from './foundation.ts';
import { renderOcrRules } from './ocrRules.ts';
import {
  checkParents,
  entriesBelow,
  isStagingName,
  readExistingText,
  readRecordAt,
} from './ownedFiles.ts';
import { findPackagePinProblems, manifestFile } from './packagePins.ts';
import { readProjectRules } from './projectRulesFile.ts';
import { findBlockProblem, findSyncedFileProblems, reportSyncedFileFinding } from './syncDrift.ts';
import type { FileState, OwnedState } from './syncDrift.ts';
import type { SyncedFile } from './syncedLinks.ts';
import { contentHash, recordPath, syncedPath } from './syncRecord.ts';
import type { SyncRecord } from './syncRecord.ts';
import { refusalMessage } from './syncRefusal.ts';
import type { SyncRefusal } from './syncRefusal.ts';

type Files<Value> = Effect.Effect<Value, PlatformError.PlatformError, FileSystem.FileSystem>;

type ReadRecord =
  | { readonly kind: 'read'; readonly record: SyncRecord }
  | { readonly kind: 'unreadable'; readonly problems: readonly Problem[] };

// What sync refuses to read or write is what the check reports, at the path sync names.
const refusalProblems = (rule: Rule, { refusal }: SyncRefusal): Problem[] => [
  { rule, path: refusal.path, message: refusalMessage(refusal) },
];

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
  { foundation, version }: { readonly foundation: Foundation; readonly version: string },
  record: SyncRecord,
): Files<readonly Problem[]> =>
  Effect.gen(function* () {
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
  guides: readonly SyncedFile[],
): Files<readonly Problem[]> =>
  Effect.gen(function* () {
    const file = yield* readExistingText(root, agentsFile);

    if (file === undefined) {
      return [];
    }

    const block = renderBlock({ layers, fullCheck });

    if (findBlock(file.text).kind !== 'broken') {
      yield* checkBlockLinks(root, block, guides);
    }

    const message = findBlockProblem(file.text, block, record);

    return message === undefined
      ? []
      : [{ rule: 'agents-block', path: agentsFile, message } satisfies Problem];
  }).pipe(
    Effect.catchTag('SyncRefusal', (refusal) =>
      Effect.succeed(refusalProblems('agents-block', refusal)),
    ),
  );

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
    const foundation = yield* readFoundation(release.foundation);
    const guides = syncedSet(foundation, config.layers);

    if (read.kind === 'unreadable') {
      return [...read.problems, ...(yield* blockProblems(root, config, undefined, guides))];
    }

    const source = { foundation, version: release.version };
    const syncedProblems = yield* syncedFileProblems(root, config, source, read.record);
    const agentsProblems = yield* blockProblems(root, config, read.record, guides);

    return [...syncedProblems, ...agentsProblems];
  });

export const checkPackagePins = (
  root: string,
  packagePins: Readonly<Record<string, string>>,
): Effect.Effect<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const file = yield* readExistingText(root, manifestFile);

    if (file === undefined) {
      return [];
    }

    return findPackagePinProblems(file.text, packagePins).map((message): Problem => ({
      rule: 'package-pin',
      path: manifestFile,
      message,
    }));
  }).pipe(
    Effect.catchTag('SyncRefusal', (refusal) =>
      Effect.succeed(refusalProblems('package-pin', refusal)),
    ),
  );
