import { syncedFolder } from '../config/configText.ts';
import type { Problem } from '../problem.ts';
import { findBlock } from './agentsBlock.ts';
import { contentHash, recordFile } from './syncRecord.ts';
import type { SyncRecord } from './syncRecord.ts';

// An unreachable file sits below a link or a file, which the folder lists as an entry of its own.
export type FileState =
  | { readonly kind: 'unreachable' }
  | { readonly kind: 'missing' }
  | { readonly kind: 'not-a-file' }
  | { readonly kind: 'file'; readonly hash: string };

export interface OwnedState {
  readonly key: string;
  readonly expected: string;
  readonly state: FileState;
}

export interface SyncedFolder {
  readonly owned: readonly OwnedState[];
  // The key of every entry below the synced folder that is not a folder.
  readonly present: readonly string[];
}

export const syncedPath = (key: string): string => `${syncedFolder}/${key}`;

const syncedProblem = (key: string, message: string): Problem => ({
  rule: 'synced-files',
  path: syncedPath(key),
  message,
});

const ownedProblem = (
  { expected, state }: OwnedState,
  recorded: string | undefined,
): string | undefined => {
  if (state.kind === 'unreachable') {
    return undefined;
  }

  if (state.kind === 'missing') {
    return 'is missing; run `stomme sync`';
  }

  if (state.kind === 'not-a-file') {
    return 'is not a regular file; remove it and run `stomme sync`';
  }

  if (state.hash !== expected && state.hash === recorded) {
    return 'holds the text of another stomme release; run `stomme sync`';
  }

  if (state.hash !== expected) {
    return 'differs from the synced text; undo the edit or remove the file, then run `stomme sync`';
  }

  return recorded === expected ? undefined : 'does not match the sync record; run `stomme sync`';
};

// The folder must hold the owned set and nothing else, and the record must describe that set.
export const findSyncedFileProblems = (
  record: SyncRecord,
  version: string,
  { owned, present }: SyncedFolder,
): Problem[] => {
  const problems: Problem[] = [];
  const ownedKeys = new Set(owned.map(({ key }) => key));
  const recordedKeys = Object.keys(record.files).toSorted();
  const known = new Set([...ownedKeys, ...recordedKeys, recordFile]);

  if (record.version !== version) {
    const message = `records stomme ${record.version}; this stomme is version ${version}; run \`stomme sync\``;

    problems.push(syncedProblem(recordFile, message));
  }

  for (const file of owned) {
    const message = ownedProblem(file, record.files[file.key]);

    if (message !== undefined) {
      problems.push(syncedProblem(file.key, message));
    }
  }

  for (const key of recordedKeys.filter((recorded) => !ownedKeys.has(recorded))) {
    const message = 'is recorded but not owned by this stomme version; run `stomme sync`';

    problems.push(syncedProblem(key, message));
  }

  for (const key of present.filter((entry) => !known.has(entry)).toSorted()) {
    problems.push(syncedProblem(key, 'is not owned by stomme; remove it'));
  }

  return problems;
};

// Without a record, only the text of the block is compared.
export const findBlockProblem = (
  text: string,
  block: string,
  record: SyncRecord | undefined,
): string | undefined => {
  const search = findBlock(text);

  if (search.kind === 'broken') {
    return `has a ${search.problem} ${search.marker} marker; keep one start and one end marker`;
  }

  if (search.kind === 'none') {
    return 'is missing the managed block; run `stomme sync`';
  }

  const current = text.slice(search.start, search.end);
  const recorded = record?.agents;

  if (current !== block) {
    const isEdited = record !== undefined && contentHash(current) !== recorded;
    const advice = isEdited ? 'undo the edit, then run `stomme sync`' : 'run `stomme sync`';

    return `has a managed block that differs from the synced block; ${advice}`;
  }

  if (record === undefined || recorded === contentHash(block)) {
    return undefined;
  }

  return 'has a managed block that does not match the sync record; run `stomme sync`';
};
