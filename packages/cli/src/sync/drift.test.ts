import { expect, it } from 'vitest';

import { pathsAndRules } from '../../tests/pathsAndRules.ts';
import { renderBlock } from './agentsBlock.ts';
import { findBlockProblem, findSyncedFileProblems, reportSyncedFileFinding } from './drift.ts';
import type { FileState, SyncedFolder } from './drift.ts';
import { contentHash } from './record.ts';
import type { SyncRecord } from './record.ts';

const hashOf = (digit: string) => digit.repeat(64);
const synced = (digit: string): FileState => ({ kind: 'file', hash: hashOf(digit) });

const record: SyncRecord = {
  version: '1.2.3',
  agents: hashOf('a'),
  files: { 'shared/coding.md': hashOf('1'), 'shared/rules.md': hashOf('2') },
};

const folder: SyncedFolder = {
  owned: [
    { key: 'shared/coding.md', expected: hashOf('1'), state: synced('1') },
    { key: 'shared/rules.md', expected: hashOf('2'), state: synced('2') },
  ],
  dropped: [],
  present: ['.sync-record.toml', 'shared/coding.md', 'shared/rules.md'],
};

const withCoding = (state: FileState, expected = hashOf('1')): SyncedFolder => ({
  ...folder,
  owned: [{ key: 'shared/coding.md', expected, state }, ...folder.owned.slice(1)],
});

const found = (changedRecord: SyncRecord, changedFolder: SyncedFolder, version = '1.2.3') => {
  const findings = findSyncedFileProblems(changedRecord, version, changedFolder);
  const problems = findings.map(reportSyncedFileFinding);

  return pathsAndRules(problems);
};

it('findSyncedFileProblems reports nothing for a folder that equals the owned set and its record', () => {
  expect(found(record, folder)).toEqual([]);
});

it('findSyncedFileProblems reports a record that another stomme version wrote', () => {
  expect(found(record, folder, '1.2.4')).toEqual([
    ['docs/stomme/.sync-record.toml', 'synced-files'],
  ]);
});

it.each([
  { name: 'is missing', changed: withCoding({ kind: 'missing' }), kind: 'drift' },
  { name: 'is not a regular file', changed: withCoding({ kind: 'not-a-file' }), kind: 'refusal' },
  { name: 'was edited', changed: withCoding(synced('9')), kind: 'edited' },
  { name: 'an older release wrote', changed: withCoding(synced('1'), hashOf('8')), kind: 'drift' },
])('findSyncedFileProblems reports a synced file that $name', ({ changed, kind }) => {
  const findings = findSyncedFileProblems(record, '1.2.3', changed);
  const problems = findings.map(reportSyncedFileFinding);

  expect(findings).toMatchObject([{ kind }]);
  expect(pathsAndRules(problems)).toEqual([['docs/stomme/shared/coding.md', 'synced-files']]);
});

it.each([
  { name: 'has no entry for', files: { 'shared/rules.md': hashOf('2') } },
  {
    name: 'has another hash for',
    files: { 'shared/coding.md': hashOf('9'), 'shared/rules.md': hashOf('2') },
  },
])('findSyncedFileProblems reports a record that $name a synced file', ({ files }) => {
  expect(found({ ...record, files }, folder)).toEqual([
    ['docs/stomme/shared/coding.md', 'synced-files'],
  ]);
});

it('findSyncedFileProblems reports a recorded file that this release does not own', () => {
  const key = 'layers/effect/guide.md';
  const recorded = hashOf('3');
  const files = { ...record.files, [key]: recorded };
  const present = [...folder.present, key];
  const dropped = [{ key, recorded, state: synced('3') }];

  expect(
    findSyncedFileProblems({ ...record, files }, '1.2.3', { ...folder, present, dropped }),
  ).toMatchObject([{ key, kind: 'drift' }]);

  const missing = {
    ...folder,
    dropped: [{ key, recorded, state: { kind: 'missing' } }],
  } satisfies SyncedFolder;

  expect(found({ ...record, files }, missing)).toEqual([
    ['docs/stomme/layers/effect/guide.md', 'synced-files'],
  ]);
});

it('findSyncedFileProblems reports an edited file that this release dropped as edited', () => {
  const key = 'layers/effect/guide.md';
  const recorded = hashOf('3');
  const files = { ...record.files, [key]: recorded };

  const changed = {
    ...folder,
    dropped: [{ key, recorded, state: synced('9') }],
    present: [...folder.present, key],
  };

  expect(findSyncedFileProblems({ ...record, files }, '1.2.3', changed)).toMatchObject([
    { key, kind: 'edited' },
  ]);
});

it('findSyncedFileProblems reports each file that is neither owned nor recorded, in path order', () => {
  const present = ['shared/notes.md', 'notes.md', ...folder.present];

  expect(found(record, { ...folder, present })).toEqual([
    ['docs/stomme/notes.md', 'synced-files'],
    ['docs/stomme/shared/notes.md', 'synced-files'],
  ]);
});

const block = renderBlock({ layers: ['effect'], fullCheck: ['pnpm', 'run', 'check'] });
const blockRecord: SyncRecord = { version: '1.2.3', agents: contentHash(block), files: {} };
const agentsText = `# Project\n\n${block}\nOwn text.\n`;
const edited = block.replace('## Shared rules', '## Rules');
const otherLayers = renderBlock({ layers: [], fullCheck: ['pnpm', 'run', 'check'] });
const otherFullCheck = renderBlock({ layers: ['effect'], fullCheck: ['pnpm', 'check'] });

it.each([
  { name: 'the block and its recorded hash', text: agentsText, blockRecord },
  { name: 'only the block', text: block, blockRecord },
  { name: 'the block and a record that cannot be read', text: agentsText, blockRecord: undefined },
])('findBlockProblem accepts a file with $name', ({ text, blockRecord: current }) => {
  expect(findBlockProblem(text, block, current)).toBeUndefined();
});

it.each([
  { name: 'no block', text: '# Project\n', record: blockRecord, kind: 'drift' },
  {
    name: 'a start marker without an end marker',
    text: agentsText.replace('<!-- stomme:end -->\n', ''),
    record: blockRecord,
    kind: 'refusal',
  },
  { name: 'two blocks', text: `${block}${block}`, record: blockRecord, kind: 'refusal' },
  { name: 'an edited block', text: edited, record: blockRecord, kind: 'edited' },
  {
    name: 'a stale block with a different layer set',
    text: otherLayers,
    record: { ...blockRecord, agents: contentHash(otherLayers) },
    kind: 'drift',
  },
  {
    name: 'a stale block with a different full check',
    text: otherFullCheck,
    record: { ...blockRecord, agents: contentHash(otherFullCheck) },
    kind: 'drift',
  },
  {
    name: 'a changed block without a readable record',
    text: edited,
    record: undefined,
    kind: 'drift',
  },
])('findBlockProblem reports $name as $kind', ({ text, record: current, kind }) => {
  expect(findBlockProblem(text, block, current)).toHaveProperty('kind', kind);
});

it.each([
  { name: 'has no hash for the block', agents: undefined },
  { name: 'has another hash for the block', agents: contentHash(edited) },
])('findBlockProblem reports drift when the record $name', ({ agents }) => {
  expect(findBlockProblem(agentsText, block, { ...blockRecord, agents })).toHaveProperty(
    'kind',
    'drift',
  );
});

it('findSyncedFileProblems reports a broken folder once and not the synced files below it', () => {
  const unreachable: SyncedFolder = {
    ...folder,
    owned: folder.owned.map(({ key, expected }) => ({
      key,
      expected,
      state: {
        kind: 'unreachable',
        refusal: { reason: 'not-a-folder', path: 'docs/stomme/shared' },
      },
    })),
    present: ['.sync-record.toml', 'shared'],
  };

  expect(found(record, unreachable)).toEqual([['docs/stomme/shared', 'synced-files']]);
});

it.each([
  { kind: 'not-a-file', reason: 'not-a-file' },
  { kind: 'link', reason: 'symbolic-link' },
] as const)('findSyncedFileProblems reports a dropped $kind as a refusal', ({ kind, reason }) => {
  const key = 'layers/effect/guide.md';
  const recorded = hashOf('3');
  const files = { ...record.files, [key]: recorded };
  const dropped = [{ key, recorded, state: { kind } }];

  expect(
    findSyncedFileProblems({ ...record, files }, '1.2.3', { ...folder, dropped }),
  ).toMatchObject([{ path: 'docs/stomme/layers/effect/guide.md', kind: 'refusal', reason }]);
});

it.each(['symbolic-link', 'not-a-folder'] as const)(
  'findSyncedFileProblems reports a dropped file blocked by a parent as %s',
  (reason) => {
    const key = 'layers/effect/guide.md';
    const path = 'docs/stomme/layers/effect';
    const recorded = hashOf('3');
    const changedRecord = { ...record, files: { ...record.files, [key]: recorded } };

    const changedFolder = {
      ...folder,
      dropped: [{ key, recorded, state: { kind: 'unreachable', refusal: { reason, path } } }],
      present: [...folder.present, 'layers/effect'],
    } satisfies SyncedFolder;

    expect(findSyncedFileProblems(changedRecord, '1.2.3', changedFolder)).toEqual([
      { kind: 'refusal', reason, path },
    ]);
  },
);
