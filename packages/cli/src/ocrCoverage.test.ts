import { expect, it } from 'vitest';

import {
  coverageExitCode,
  coverageFragment,
  coverageStatusLines,
  escapedText,
  parseCoverage,
} from './ocrCoverage.ts';
import type { Coverage } from './ocrCoverage.ts';

interface Item {
  readonly item_id: string;
  readonly path: string;
  readonly classification?: string | null;
  readonly reason?: string | null;
}

interface Record {
  readonly selected: readonly Item[];
  readonly completed: readonly Item[];
  readonly reused: readonly Item[];
  readonly failed: readonly Item[];
  readonly waived: readonly Item[];
  readonly excluded: readonly { readonly path: string; readonly exclude_reason: string }[];
}

const emptyRecord: Record = {
  selected: [],
  completed: [],
  reused: [],
  failed: [],
  waived: [],
  excluded: [],
};

const item = (path: string, extra: Partial<Item> = {}): Item => ({
  item_id: `id-${path}`,
  path,
  ...extra,
});

const result = (status: string, record: Partial<Record>, terminalState = status) => ({
  status,
  manifest: {
    schema_version: 'ocr.run-manifest/v1',
    terminal_state: terminalState,
    coverage: { ...emptyRecord, ...record },
  },
});

const encode = (value: unknown) => Buffer.from(JSON.stringify(value));

const coverageOf = (value: unknown): Coverage => {
  const parsed = parseCoverage(encode(value), 'result.json');

  if (parsed.kind !== 'coverage') {
    throw new Error(`expected a usable result: ${parsed.message}`);
  }

  return parsed.coverage;
};

const unusable = (value: unknown, label = 'result.json') => {
  const parsed = parseCoverage(encode(value), label);

  return parsed.kind === 'unusable' ? parsed : undefined;
};

const failedWith = (failed: Partial<Item>) =>
  coverageOf(
    result('failed', {
      selected: [item('src/main.ts')],
      failed: [item('src/main.ts', { classification: 'provider', reason: 'failed', ...failed })],
    }),
  );

const bullet = (coverage: Coverage) =>
  coverageFragment(coverage).find((line) => line.startsWith('- '));

it('parseCoverage counts a completed file as reviewed and exits 0', () => {
  const selected = [item('src/main.ts')];
  const coverage = coverageOf(result('complete', { selected, completed: selected }));

  expect(coverage).toEqual({
    selected: 1,
    reviewed: 1,
    unreviewed: [],
    excluded: [],
    outcome: 'reviewed',
  });

  expect(coverageExitCode(coverage)).toBe(0);

  expect(coverageFragment(coverage)).toEqual([
    '### Review coverage',
    '',
    'OCR reviewed 1 of 1 selected file.',
  ]);

  expect(coverageStatusLines(coverage)).toEqual([
    'OCR review complete: reviewed 1 of 1 selected file',
  ]);
});

it('parseCoverage counts a file reused from an earlier run as reviewed', () => {
  const selected = [item('src/a.ts'), item('src/b.ts')];

  const coverage = coverageOf(
    result('complete', { selected, completed: [item('src/a.ts')], reused: [item('src/b.ts')] }),
  );

  expect(coverage.reviewed).toBe(2);
  expect(coverageExitCode(coverage)).toBe(0);

  expect(coverageStatusLines(coverage)).toEqual([
    'OCR review complete: reviewed 2 of 2 selected files',
  ]);
});

it('parseCoverage reports a selected file with no record as unreviewed and exits 2', () => {
  const coverage = coverageOf(result('complete', { selected: [item('src/main.ts')] }));

  expect(coverage.unreviewed).toEqual([
    { path: 'src/main.ts', classification: 'unknown', reason: 'no coverage record' },
  ]);

  expect(coverage.reviewed).toBe(0);
  expect(coverageExitCode(coverage)).toBe(2);
});

it('parseCoverage reports a waived file as unreviewed with its reason', () => {
  const coverage = coverageOf(
    result('complete', {
      selected: [item('src/main.ts')],
      waived: [item('src/main.ts', { reason: 'accepted by a maintainer' })],
    }),
  );

  expect(coverage.unreviewed).toEqual([
    { path: 'src/main.ts', classification: 'waived', reason: 'accepted by a maintainer' },
  ]);

  expect(coverageExitCode(coverage)).toBe(2);
});

it('parseCoverage reads a missing or null classification and reason of a failed file', () => {
  const coverage = coverageOf(
    result('partial', {
      selected: [item('src/a.ts'), item('src/b.ts')],
      failed: [item('src/a.ts'), item('src/b.ts', { classification: null, reason: null })],
    }),
  );

  expect(coverage.unreviewed).toEqual([
    { path: 'src/a.ts', classification: 'unknown', reason: 'no coverage record' },
    { path: 'src/b.ts', classification: 'unknown', reason: 'no coverage record' },
  ]);
});

it('a partial review exits 2 and lists only the unreviewed files in path order', () => {
  const selected = [item('src/z.ts'), item('src/done.ts'), item('src/a.ts')];

  const coverage = coverageOf(
    result('partial', {
      selected,
      completed: [item('src/done.ts')],
      failed: [
        item('src/z.ts', { classification: 'budget', reason: 'ran out of rounds' }),
        item('src/a.ts', { classification: 'provider', reason: 'request failed' }),
      ],
    }),
  );

  expect(coverageExitCode(coverage)).toBe(2);

  expect(coverageFragment(coverage)).toEqual([
    '### Review coverage',
    '',
    'OCR reviewed 1 of 3 selected files. The check fails until every selected file is reviewed.',
    '',
    'Not reviewed:',
    '',
    '- `src/a.ts`: `provider`, `request failed`',
    '- `src/z.ts`: `budget`, `ran out of rounds`',
  ]);

  expect(coverageStatusLines(coverage)).toEqual([
    'OCR review partial: reviewed 1 of 3 selected files',
    'src/a.ts: not reviewed (provider: request failed)',
    'src/z.ts: not reviewed (budget: ran out of rounds)',
  ]);
});

it('a failed run exits 1 even when it reviewed some files', () => {
  const coverage = coverageOf(
    result('failed', {
      selected: [item('src/a.ts'), item('src/b.ts')],
      completed: [item('src/a.ts')],
      failed: [item('src/b.ts', { classification: 'provider', reason: 'request failed' })],
    }),
  );

  expect(coverageExitCode(coverage)).toBe(1);

  expect(coverageFragment(coverage)).toEqual([
    '### Review coverage',
    '',
    'The OCR review failed. OCR reviewed 1 of 2 selected files.',
    '',
    'Not reviewed:',
    '',
    '- `src/b.ts`: `provider`, `request failed`',
  ]);

  expect(coverageStatusLines(coverage)).toEqual([
    'OCR review failed: reviewed 1 of 2 selected files',
    'src/b.ts: not reviewed (provider: request failed)',
  ]);
});

it('a failed run exits 1 even when every selected file is reviewed', () => {
  const selected = [item('src/a.ts')];
  const coverage = coverageOf(result('failed', { selected, completed: selected }));

  expect(coverageExitCode(coverage)).toBe(1);
});

it('a skipped run exits 0 and lists the excluded files in path order', () => {
  const coverage = coverageOf(
    result('skipped', {
      excluded: [
        { path: 'src/b.test.ts', exclude_reason: 'default_path' },
        { path: 'docs/a.md', exclude_reason: 'unsupported_ext' },
      ],
    }),
  );

  expect(coverageExitCode(coverage)).toBe(0);

  expect(coverageFragment(coverage)).toEqual([
    '### Review coverage',
    '',
    'OCR selected no files to review.',
    '',
    '<details>',
    '<summary>2 files excluded by the review rules</summary>',
    '',
    '- `docs/a.md`: `unsupported_ext`',
    '- `src/b.test.ts`: `default_path`',
    '</details>',
  ]);

  expect(coverageStatusLines(coverage)).toEqual(['OCR review skipped: no files selected']);
});

it('coverageFragment counts one excluded file in the singular', () => {
  const coverage = coverageOf(
    result('skipped', { excluded: [{ path: 'docs/a.md', exclude_reason: 'unsupported_ext' }] }),
  );

  expect(coverageFragment(coverage)).toContain(
    '<summary>1 file excluded by the review rules</summary>',
  );
});

it('parseCoverage accepts fields it does not read', () => {
  const selected = [{ ...item('src/main.ts'), fingerprint: 'abc' }];
  const base = result('complete', { selected, completed: selected });
  const value = { ...base, extra: true, manifest: { ...base.manifest, extra: {} } };

  expect(coverageOf(value).reviewed).toBe(1);
});

it.each([
  {
    name: 'a partial result with every file reviewed',
    value: result('partial', {
      selected: [item('src/a.ts')],
      completed: [item('src/a.ts')],
    }),
    reason: 'inconsistent-partial',
  },
  {
    name: 'another schema version',
    value: {
      status: 'complete',
      manifest: { ...result('complete', {}).manifest, schema_version: 'ocr.run-manifest/v2' },
    },
    reason: 'unsupported-schema',
  },
  {
    name: 'a status that differs from the terminal state',
    value: result('complete', {}, 'partial'),
    reason: 'status-mismatch',
  },
  { name: 'an unknown status', value: result('running', {}), reason: 'unknown-status' },
  { name: 'a result without a manifest', value: { status: 'complete' }, reason: 'invalid-json' },
  {
    name: 'a record without the waived list',
    value: {
      status: 'complete',
      manifest: {
        ...result('complete', {}).manifest,
        coverage: { selected: [], completed: [], reused: [], failed: [], excluded: [] },
      },
    },
    reason: 'invalid-json',
  },
  {
    name: 'a selected file without an item id',
    value: result('complete', { selected: [{ path: 'src/a.ts' } as Item] }),
    reason: 'invalid-json',
  },
  { name: 'a root that is not an object', value: [], reason: 'invalid-json' },
])('parseCoverage refuses $name', ({ value, reason }) => {
  expect(unusable(value)?.reason).toBe(reason);
});

it('parseCoverage refuses text that is not JSON', () => {
  const parsed = parseCoverage(Buffer.from('{'), 'result.json');

  expect(parsed).toMatchObject({ kind: 'unusable', reason: 'invalid-json' });
});

it('parseCoverage refuses bytes that are not UTF-8', () => {
  const bytes = Buffer.concat([Buffer.from('{"status":"'), Uint8Array.of(0xff), Buffer.from('"}')]);

  expect(parseCoverage(bytes, 'result.json')).toMatchObject({
    kind: 'unusable',
    reason: 'invalid-json',
  });
});

it.each([
  { name: 'text that is not JSON', bytes: Buffer.from('{\n"status":\n') },
  { name: 'a missing field', bytes: encode({ status: 'complete' }) },
  { name: 'a status that differs', bytes: encode(result('complete', {}, 'partial')) },
])('parseCoverage names the file with $name on one escaped line', ({ bytes }) => {
  const parsed = parseCoverage(bytes, 'a\nb\\c.json');

  expect(parsed.kind).toBe('unusable');
  expect(parsed.kind === 'unusable' && parsed.message).toMatch(/^a\\nb\\\\c\.json [^\n\r]+$/u);
});

it.each([
  {
    name: 'the schema version',
    value: {
      status: 'complete',
      manifest: { ...result('complete', {}).manifest, schema_version: 'v2\r\n' },
    },
    escaped: String.raw`v2\r\n`,
  },
  { name: 'the status', value: result('run\tning', {}), escaped: String.raw`run\tning` },
  {
    name: 'the terminal state',
    value: result('failed', {}, 'failed\n'),
    escaped: String.raw`failed\n`,
  },
])('parseCoverage escapes $name in the message of an unusable result', ({ value, escaped }) => {
  const message = unusable(value)?.message;

  expect(message).toContain(escaped);
  expect(message).not.toMatch(/[\n\r\t]/u);
});

it.each([
  { name: 'a backslash before n', text: String.raw`x\n`, escaped: String.raw`x\\n` },
  { name: 'a line break', text: 'x\n', escaped: String.raw`x\n` },
  { name: 'a carriage return', text: 'x\r', escaped: String.raw`x\r` },
  { name: 'a tab', text: 'x\t', escaped: String.raw`x\t` },
  { name: 'a control character', text: 'x\u0001y', escaped: String.raw`x\u{1}y` },
  { name: 'a C1 control character', text: 'x\u0085y', escaped: String.raw`x\u{85}y` },
  { name: 'a delete character', text: 'x\u007Fy', escaped: String.raw`x\u{7f}y` },
  { name: 'a line separator', text: 'x\u2028y', escaped: String.raw`x\u{2028}y` },
  { name: 'a paragraph separator', text: 'x\u2029y', escaped: String.raw`x\u{2029}y` },
  ...[
    0x20_2a, 0x20_2b, 0x20_2c, 0x20_2d, 0x20_2e, 0x20_66, 0x20_67, 0x20_68, 0x20_69, 0x20_0e,
    0x20_0f, 0x06_1c,
  ].map((codePoint) => ({
    name: `the bidi control U+${codePoint.toString(16)}`,
    text: `x${String.fromCodePoint(codePoint)}y`,
    escaped: `x\\u{${codePoint.toString(16)}}y`,
  })),
  { name: 'a zero width non-joiner', text: 'می\u200Cخواهم.md', escaped: 'می\u200Cخواهم.md' },
  {
    name: 'a zero width joiner in an emoji',
    text: '\u{1F468}\u200D\u{1F469}',
    escaped: '\u{1F468}\u200D\u{1F469}',
  },
  { name: 'a byte order mark', text: 'x\uFEFFy', escaped: 'x\uFEFFy' },
])('escapedText writes $name as $escaped', ({ text, escaped }) => {
  expect(escapedText(text)).toBe(escaped);
});

it('a path with a line break stays on one line in the fragment and the status lines', () => {
  const coverage = coverageOf(result('complete', { selected: [item('x\n ')] }));

  expect(bullet(coverage)).toBe('- ` x\\n  `: `unknown`, `no coverage record`');

  expect(coverageStatusLines(coverage)).toEqual([
    'OCR review partial: reviewed 0 of 1 selected file',
    String.raw`x\n : not reviewed (unknown: no coverage record)`,
  ]);
});

it('a classification and a reason with a line break stay on one line', () => {
  const coverage = failedWith({ classification: 'provider\n', reason: 'failed\nreason' });

  expect(bullet(coverage)).toBe('- `src/main.ts`: `provider\\n`, `failed\\nreason`');

  const unreviewedLine = coverageStatusLines(coverage).at(-1);

  expect(unreviewedLine).toBe(String.raw`src/main.ts: not reviewed (provider\n: failed\nreason)`);
});

it('an exclude reason with a line break stays on one line', () => {
  const coverage = coverageOf(
    result('skipped', { excluded: [{ path: 'src/a.ts', exclude_reason: 'user\nexclude' }] }),
  );

  expect(bullet(coverage)).toBe('- `src/a.ts`: `user\\nexclude`');
});

it('a line break and a backslash before n in a reason read differently', () => {
  expect(bullet(failedWith({ reason: 'a\nb' }))).toBe('- `src/main.ts`: `provider`, `a\\nb`');

  expect(bullet(failedWith({ reason: String.raw`a\nb` }))).toBe(
    '- `src/main.ts`: `provider`, `a\\\\nb`',
  );
});

it.each(['Expected **literal** stars', '<b>x</b>', '@user', '#51', '(empty)'])(
  'coverageFragment keeps the reason %s literal inside a code span',
  (reason) => {
    expect(bullet(failedWith({ reason }))).toBe(`- \`src/main.ts\`: \`provider\`, \`${reason}\``);
  },
);

it.each([
  { name: 'a backtick inside', text: 'src/a`b.ts', span: '``src/a`b.ts``' },
  { name: 'a run of two backticks', text: 'a``b', span: '```a``b```' },
  { name: 'a backtick first', text: '`src/a.ts', span: '`` `src/a.ts ``' },
  { name: 'a backtick last', text: 'src/a.ts`', span: '`` src/a.ts` ``' },
  { name: 'a space on both sides', text: ' padded ', span: '`  padded  `' },
  { name: 'a space first', text: ' padded', span: '`  padded `' },
  { name: 'a space last', text: 'padded ', span: '` padded  `' },
  { name: 'only spaces', text: '   ', span: '`   `' },
])('coverageFragment writes a reason with $name as a whole code span', ({ text, span }) => {
  expect(bullet(failedWith({ reason: text }))).toBe(`- \`src/main.ts\`: \`provider\`, ${span}`);
});

it('coverageFragment writes an empty path, classification and reason as plain text', () => {
  const coverage = coverageOf(
    result('failed', {
      selected: [{ item_id: 'a', path: '' }],
      failed: [{ item_id: 'a', path: '', classification: '', reason: '' }],
    }),
  );

  const unreviewedLine = coverageStatusLines(coverage).at(-1);

  expect(bullet(coverage)).toBe('- (empty): (empty), (empty)');
  expect(unreviewedLine).toBe(': not reviewed (: )');
});

it('coverageFragment writes an empty exclude reason as plain text', () => {
  const coverage = coverageOf(
    result('skipped', { excluded: [{ path: 'vendor/x.js', exclude_reason: '' }] }),
  );

  expect(bullet(coverage)).toBe('- `vendor/x.js`: (empty)');
});
