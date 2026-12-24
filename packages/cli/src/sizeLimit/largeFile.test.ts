import { describe, expect, it } from 'vitest';

import type { LargeFile } from '../config/text.ts';
import { largeFileProblems, productionLimit, testLimit } from './largeFile.ts';

type Lines = Readonly<Record<string, number>>;

const reported = (base: Lines, current: Lines, largeFiles: readonly LargeFile[] = []) => {
  const before = new Map(Object.entries(base));
  const after = new Map(Object.entries(current));
  const problems = largeFileProblems(before, after, largeFiles, 'origin/main');

  return problems.map(({ rule, path }) => [rule, path]);
};

const large = productionLimit + 100;

describe('largeFileProblems', () => {
  it.each([
    { name: 'a production file', path: 'src/view.ts', limit: productionLimit },
    { name: 'a unit test', path: 'src/view.test.ts', limit: testLimit },
    { name: 'a file in a tests folder', path: 'tests/setup.ts', limit: testLimit },
  ])('reports $name only above its limit', ({ path, limit }) => {
    expect(reported({}, { [path]: limit })).toEqual([]);
    expect(reported({}, { [path]: limit + 1 })).toEqual([['large-file', path]]);
  });

  it('reports only the large file that grew', () => {
    const base = { 'src/a.ts': large, 'src/b.ts': large };

    expect(reported(base, { ...base, 'src/b.ts': large + 1 })).toEqual([
      ['large-file', 'src/b.ts'],
    ]);
  });

  it.each([
    { name: 'stays the same', current: { 'src/a.ts': large } },
    { name: 'shrinks', current: { 'src/a.ts': large - 1 } },
    { name: 'moves', current: { 'src/b.ts': large } },
    {
      name: 'splits in two files',
      current: { 'src/a.ts': productionLimit + 10, 'src/b.ts': productionLimit + 20 },
    },
  ])('accepts an old large file that $name', ({ current }) => {
    expect(reported({ 'src/a.ts': large }, current)).toEqual([]);
  });

  it('holds a listed file to its own number of lines', () => {
    const base = { 'src/a.ts': large };
    const listed = [{ path: 'src/a.ts', lines: large + 10 }];

    expect(reported(base, { 'src/a.ts': large + 10 }, listed)).toEqual([]);

    expect(reported(base, { 'src/a.ts': large + 11 }, listed)).toEqual([
      ['large-file', 'src/a.ts'],
    ]);
  });

  it('accepts a listed file over its number that the change did not grow', () => {
    const lines = { 'src/a.ts': large };

    expect(reported(lines, lines, [{ path: 'src/a.ts', lines: large - 10 }])).toEqual([]);
  });

  it('holds the new half of a split listed file to the shared limit', () => {
    const base = { 'src/a.ts': 3000 };
    const listed = [{ path: 'src/a.ts', lines: 3000 }];

    expect(
      reported(base, { 'src/a.ts': 3000 - productionLimit, 'src/b.ts': productionLimit }, listed),
    ).toEqual([]);

    expect(reported(base, { 'src/a.ts': 1500, 'src/b.ts': 1500 }, listed)).toEqual([
      ['large-file', 'src/b.ts'],
    ]);
  });

  it('accepts the entry of a file that was already back under the limit', () => {
    const lines = { 'src/a.ts': productionLimit };

    expect(reported(lines, lines, [{ path: 'src/a.ts', lines: large }])).toEqual([]);
  });

  it.each([
    { name: 'is missing', current: {} },
    { name: 'is back under the limit', current: { 'src/a.ts': productionLimit } },
  ])('reports the entry of a listed file that $name', ({ current }) => {
    const listed = [{ path: 'src/a.ts', lines: large }];

    expect(reported({ 'src/a.ts': large }, current, listed)).toEqual([
      ['large-file', 'stomme.toml'],
    ]);
  });
});
