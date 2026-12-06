import { expect, it } from 'vitest';

import { contentHash, parseRecord, renderRecord } from './syncRecord.ts';
import type { SyncRecord } from './syncRecord.ts';

const digest = 'a'.repeat(64);

const record: SyncRecord = {
  version: '0.3.0',
  agents: 'b'.repeat(64),
  files: { 'shared/coding.md': digest, 'layers/pi/guide.md': 'c'.repeat(64) },
};

it('parseRecord reads what renderRecord writes', () => {
  expect(parseRecord(renderRecord(record))).toEqual({ kind: 'valid', record });
});

it('renderRecord writes the files in path order and leaves out a missing agents hash', () => {
  const text = renderRecord({ version: '0.3.0', agents: undefined, files: record.files });

  expect(text).not.toContain('agents');
  expect(text.indexOf('layers/pi/guide.md')).toBeLessThan(text.indexOf('shared/coding.md'));
});

it('contentHash is the SHA-256 of the text in lowercase hex', () => {
  expect(contentHash('abc')).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

it.each([
  { name: 'text that is not TOML', text: 'schema = ' },
  { name: 'another schema', text: `schema = 3\nversion = "0.3.0"\n` },
  { name: 'a record without a schema', text: `version = "0.3.0"\n` },
  { name: 'an unknown key', text: `schema = 2\nversion = "0.3.0"\nextra = 1\n` },
  {
    name: 'a hash that is not SHA-256 hex',
    text: `schema = 2\nversion = "1"\n[files]\n"a.md" = "xyz"\n`,
  },
  ...['/a.md', 'a//b.md', './a.md', 'a/../b.md', '.sync-record.toml', 'a\\b.md', ''].map((key) => ({
    name: `the unsafe key "${key}"`,
    text: `schema = 2\nversion = "1"\n[files]\n${JSON.stringify(key)} = "${digest}"\n`,
  })),
])('parseRecord rejects $name', ({ text }) => {
  expect(parseRecord(text).kind).toBe('malformed');
});

it.each([
  { name: 'with files', files: record.files },
  { name: 'without files', files: {} },
])('renderRecord ends a record $name with one line break', ({ files }) => {
  expect(renderRecord({ ...record, files })).toMatch(/[^\n]\n$/u);
});

it.each([String.raw`\u0000`, String.raw`\t`, String.raw`\u007f`])(
  'parseRecord refuses an escaped %s control character in a file key',
  (escape) => {
    const text = `schema = 2\nversion = "1"\n[files]\n"a${escape}.md" = "${digest}"\n`;

    expect(parseRecord(text).kind).toBe('malformed');
  },
);
