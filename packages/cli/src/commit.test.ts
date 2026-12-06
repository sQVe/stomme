import { expect, it } from 'vitest';

import { isCommit } from './commit.ts';

const commit = '0123456789abcdef0123456789abcdef01234567';

it('isCommit accepts 40 lowercase hex characters', () => {
  expect(isCommit(commit)).toBe(true);
});

it.each([
  { name: 'an empty value', value: '' },
  { name: 'a short commit', value: commit.slice(1) },
  { name: 'a long commit', value: `${commit}0` },
  { name: 'an upper-case commit', value: commit.toUpperCase() },
  { name: 'a letter after f', value: `g${commit.slice(1)}` },
  { name: 'a commit with a line break', value: `${commit}\n` },
  { name: 'a tag', value: 'v1.2.3' },
])('isCommit rejects $name', ({ value }) => {
  expect(isCommit(value)).toBe(false);
});
