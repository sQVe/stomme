import { expect, it } from 'vitest';

import { describeDifference, renderWorkflow, workflowDifference } from './workflowDifference.ts';

const commit = '0123456789abcdef0123456789abcdef01234567';
const otherCommit = '89abcdef0123456789abcdef0123456789abcdef';
const version = '1.2.3';
const pinLine = 4;
const lastLine = 5;

const skeleton = [
  'name: Sync stomme',
  'jobs:',
  '  sync:',
  '    uses: sQVe/stomme/.github/workflows/sync-update.yml@{{commit}} # v{{version}}',
  '    secrets: inherit',
  '',
].join('\n');

const pin = `    uses: sQVe/stomme/.github/workflows/sync-update.yml@${commit} # v${version}\n`;
const expected = renderWorkflow(skeleton, version, commit);
const differenceFrom = (found: string) => workflowDifference(expected, found);

it('renderWorkflow replaces every placeholder with the commit and the version', () => {
  const twice = `${skeleton}# {{commit}} {{version}}\n`;
  const text = renderWorkflow(twice, version, commit);

  expect(text.split('\n')[pinLine - 1]).toBe(pin.trimEnd());
  expect(text).not.toContain('{{');
  expect(text.endsWith(`# ${commit} ${version}\n`)).toBe(true);
});

it('workflowDifference finds none in the rendered skeleton', () => {
  expect(differenceFrom(expected)).toBeUndefined();
});

it.each([
  { name: 'another commit', found: renderWorkflow(skeleton, version, otherCommit) },
  { name: 'the tag form', found: expected.replace(commit, `v${version}`) },
  { name: 'another version comment', found: expected.replace(`# v${version}`, '# v0.0.1') },
  {
    name: 'the pin inside a run body',
    found: expected.replace(pin, `    run: |\n      ${pin.trimStart()}`),
  },
])('workflowDifference reports the pin line for $name', ({ found }) => {
  const foundLine = found.split('\n')[pinLine - 1] ?? '';

  expect(differenceFrom(found)).toEqual({
    kind: 'line',
    line: pinLine,
    expected: pin,
    found: `${foundLine}\n`,
  });
});

it('workflowDifference reports the pin line when the right pin follows in a folded scalar', () => {
  const folded = `  probe:\n    steps:\n      - run: >-\n          ${pin.trimStart()}`;
  const found = `${renderWorkflow(skeleton, version, otherCommit)}${folded}`;

  expect(differenceFrom(found)).toMatchObject({ kind: 'line', line: pinLine });
});

it('workflowDifference reports the job line of a workflow with another job name', () => {
  expect(differenceFrom(expected.replace('  sync:', '  copy:'))).toMatchObject({
    kind: 'line',
    line: 3,
  });
});

it('workflowDifference reports a found file that lacks the last line as ending first', () => {
  const found = expected
    .split('\n')
    .slice(0, lastLine - 1)
    .join('\n');

  expect(differenceFrom(`${found}\n`)).toEqual({ kind: 'found-ends-first' });
});

it('workflowDifference reports a found file with one more line as the expected file ending first', () => {
  expect(differenceFrom(`${expected}  extra: line\n`)).toEqual({ kind: 'expected-ends-first' });
});

it('workflowDifference reports a last line that is cut short as a differing line', () => {
  expect(differenceFrom(expected.slice(0, -'inherit\n'.length))).toEqual({
    kind: 'line',
    line: lastLine,
    expected: '    secrets: inherit\n',
    found: '    secrets: ',
  });
});

it('workflowDifference reports the last line of a workflow without the final newline', () => {
  expect(differenceFrom(expected.trimEnd())).toEqual({
    kind: 'line',
    line: lastLine,
    expected: '    secrets: inherit\n',
    found: '    secrets: inherit',
  });
});

it('workflowDifference reports the first line of a workflow with CRLF line endings', () => {
  expect(differenceFrom(expected.replaceAll('\n', '\r\n'))).toEqual({
    kind: 'line',
    line: 1,
    expected: 'name: Sync stomme\n',
    found: 'name: Sync stomme\r\n',
  });
});

it('describeDifference shows a line ending, a carriage return and a backslash as escapes', () => {
  const text = describeDifference({ kind: 'line', line: 7, expected: 'a\n', found: 'a\\n\r\n' });

  expect(text).toBe('Line 7 differs.\nExpected:\n  a\\n\nFound:\n  a\\\\n\\r\\n');
});

it('describeDifference says which file ends first', () => {
  const texts = [
    describeDifference({ kind: 'found-ends-first' }),
    describeDifference({ kind: 'expected-ends-first' }),
  ];

  expect(texts).toEqual(['The found file ends first.', 'The expected file ends first.']);
});
