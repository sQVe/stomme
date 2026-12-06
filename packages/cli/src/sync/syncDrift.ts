import type { Problem } from '../problem.ts';
import { agentsFile, findBlock } from './agentsBlock.ts';
import { contentHash, recordFile, syncedPath } from './syncRecord.ts';
import type { SyncRecord } from './syncRecord.ts';
import { refusalMessage } from './syncRefusal.ts';
import type { Refusal } from './syncRefusal.ts';
import { classifyContent } from './syncState.ts';

export type FileState =
  | { readonly kind: 'unreachable'; readonly refusal: Refusal }
  | { readonly kind: 'missing' }
  | { readonly kind: 'not-a-file' }
  | { readonly kind: 'link' }
  | { readonly kind: 'file'; readonly hash: string };

interface EntryState {
  readonly key: string;
  readonly state: FileState;
}

export interface OwnedState extends EntryState {
  readonly expected: string | undefined;
}

interface DroppedState extends EntryState {
  readonly recorded: string;
}

export interface SyncedFolder {
  readonly owned: readonly OwnedState[];
  readonly dropped: readonly DroppedState[];
  // The keys of entries below the synced folder, excluding folders and stale staging files.
  readonly present: readonly string[];
}

type SyncedFileFinding =
  | { readonly key: string; readonly kind: 'edited' }
  | { readonly key: string; readonly kind: 'drift'; readonly message: string }
  | (Refusal & { readonly kind: 'refusal' });

interface BlockFinding {
  readonly kind: 'edited' | 'drift' | 'refusal';
  readonly message: string;
}

const drift = (key: string, message: string): SyncedFileFinding => ({
  key,
  kind: 'drift',
  message,
});

export const reportSyncedFileFinding = (finding: SyncedFileFinding): Problem => {
  if (finding.kind === 'refusal') {
    const message = refusalMessage(finding);

    return { rule: 'synced-files', path: finding.path, message };
  }

  const path = syncedPath(finding.key);

  const message =
    finding.kind === 'edited'
      ? `${refusalMessage({ reason: 'edited', path })}, then run \`stomme sync\``
      : finding.message;

  return { rule: 'synced-files', path, message };
};

const nonFileFinding = (key: string, kind: 'not-a-file' | 'link'): SyncedFileFinding => {
  const reason = kind === 'link' ? 'symbolic-link' : 'not-a-file';

  return { kind: 'refusal', path: syncedPath(key), reason };
};

const ownedProblem = (
  { expected, key, state }: OwnedState,
  recordedFiles: SyncRecord['files'] | undefined,
): SyncedFileFinding | undefined => {
  if (state.kind === 'unreachable') {
    return { kind: 'refusal', ...state.refusal };
  }

  if (state.kind === 'missing') {
    return drift(key, 'is missing; run `stomme sync`');
  }

  if (state.kind === 'not-a-file' || state.kind === 'link') {
    return nonFileFinding(key, state.kind);
  }

  const recorded = recordedFiles?.[key];
  const content = classifyContent(state.hash, expected, recorded);

  if (expected === undefined) {
    return content === 'edited' ? { key, kind: 'edited' } : undefined;
  }

  if (content === 'stale') {
    return drift(key, 'holds the text of another stomme release; run `stomme sync`');
  }

  if (content !== 'synced') {
    return { key, kind: 'edited' };
  }

  return recordedFiles === undefined || recorded === expected
    ? undefined
    : drift(key, 'does not match the sync record; run `stomme sync`');
};

const droppedProblem = ({ key, state, recorded }: DroppedState): SyncedFileFinding => {
  if (state.kind === 'unreachable') {
    return { kind: 'refusal', ...state.refusal };
  }

  if (state.kind === 'not-a-file' || state.kind === 'link') {
    return nonFileFinding(key, state.kind);
  }

  if (state.kind === 'file' && classifyContent(state.hash, undefined, recorded) === 'edited') {
    return { key, kind: 'edited' };
  }

  return drift(key, 'is recorded but not owned by this stomme version; run `stomme sync`');
};

// The folder must hold the owned set and nothing else, and the record must describe that set.
export const findSyncedFileProblems = (
  record: SyncRecord | undefined,
  version: string,
  { owned, dropped, present }: SyncedFolder,
): SyncedFileFinding[] => {
  const problems: SyncedFileFinding[] = [];
  const recordedKeys = Object.keys(record?.files ?? {});
  const known = new Set([...owned.map(({ key }) => key), ...recordedKeys, recordFile]);

  const refusedPaths = new Set<string>();

  const add = (finding: SyncedFileFinding | undefined) => {
    if (finding === undefined) {
      return;
    }

    if (finding.kind === 'refusal') {
      if (refusedPaths.has(finding.path)) {
        return;
      }

      refusedPaths.add(finding.path);
    }

    problems.push(finding);
  };

  if (record !== undefined && record.version !== version) {
    const message = `records stomme ${record.version}; this stomme is version ${version}; run \`stomme sync\``;

    problems.push(drift(recordFile, message));
  }

  for (const file of owned) {
    add(ownedProblem(file, record?.files));
  }

  for (const file of dropped) {
    add(droppedProblem(file));
  }

  const extra = present.filter((key) => !known.has(key) && !refusedPaths.has(syncedPath(key)));

  for (const key of extra.toSorted()) {
    const message = refusalMessage({ reason: 'extra-file', path: syncedPath(key) });

    problems.push(drift(key, message));
  }

  return problems;
};

// Without a record, only the text of the block is compared.
export const findBlockProblem = (
  text: string,
  block: string,
  record: SyncRecord | undefined,
): BlockFinding | undefined => {
  const search = findBlock(text);

  if (search.kind === 'broken') {
    const { problem, marker } = search;

    const message = refusalMessage({ reason: 'block-markers', path: agentsFile, problem, marker });

    return { kind: 'refusal', message };
  }

  if (search.kind === 'none') {
    return { kind: 'drift', message: 'is missing the managed block; run `stomme sync`' };
  }

  const current = text.slice(search.start, search.end);
  const expected = contentHash(block);
  const state = classifyContent(contentHash(current), expected, record?.agents);

  if (state !== 'synced') {
    const isEdited = record !== undefined && state !== 'stale';
    const advice = isEdited ? 'undo the edit, then run `stomme sync`' : 'run `stomme sync`';
    const kind = isEdited ? 'edited' : 'drift';
    const message = `has a managed block that differs from the synced block; ${advice}`;

    return { kind, message };
  }

  if (record === undefined || record.agents === expected) {
    return undefined;
  }

  return {
    kind: 'drift',
    message: 'has a managed block that does not match the sync record; run `stomme sync`',
  };
};
