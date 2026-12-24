import { describe, expect, it } from 'vitest';

import { crowdedFolderProblems, folderLimit } from './crowdedFolder.ts';

const names = (folder: string, count: number, prefix = 'file') =>
  Array.from({ length: count }, (_, index) => `${folder}/${prefix}${index}.ts`);

const grownFolders = (base: readonly string[], current: readonly string[]) =>
  crowdedFolderProblems(base, current, 'origin/main').map(({ rule, path }) => [rule, path]);

const full = names('src', folderLimit);

const crowded = names('src', folderLimit + 5);

describe('crowdedFolderProblems', () => {
  it('reports a folder that grows past the limit', () => {
    expect(grownFolders(full, [...full, 'src/more.ts'])).toEqual([['crowded-folder', 'src']]);
  });

  it('accepts a folder that grows up to the limit', () => {
    expect(grownFolders(full.slice(1), full)).toEqual([]);
  });

  it('reports a new folder over the limit', () => {
    expect(grownFolders([], crowded)).toEqual([['crowded-folder', 'src']]);
  });

  it('reports only the crowded folder that grew', () => {
    const other = names('lib', folderLimit + 1);

    expect(grownFolders([...crowded, ...other], [...crowded, ...other, 'lib/more.ts'])).toEqual([
      ['crowded-folder', 'lib'],
    ]);
  });

  it('counts a tests folder', () => {
    expect(grownFolders([], names('tests', folderLimit + 1))).toEqual([
      ['crowded-folder', 'tests'],
    ]);
  });

  it.each([
    { name: 'an old crowded folder that stays the same', current: crowded },
    { name: 'a rename inside a crowded folder', current: [...crowded.slice(1), 'src/other.ts'] },
    {
      name: 'a crowded folder that moves',
      current: crowded.map((path) => path.replace('src/', 'lib/')),
    },
    {
      name: 'a crowded folder that splits in two',
      current: crowded.map((path, index) => (index < 3 ? path : path.replace('src/', 'src/new/'))),
    },
    {
      name: 'a test and a stylesheet of a file already there',
      current: [...crowded, 'src/file0.test.ts', 'src/File0.css'],
    },
    {
      name: 'files that are not code',
      current: [...crowded, 'src/notes.md', 'src/styles.d.ts', 'src/data.json'],
    },
  ])('accepts $name', ({ current }) => {
    expect(grownFolders(crowded, current)).toEqual([]);
  });

  it('names the files that share a first word in the crowded folder only', () => {
    const family = ['A', 'B', 'C', 'D'].map((suffix) => `src/summary${suffix}.ts`);
    const elsewhere = ['A', 'B', 'C', 'D'].map((suffix) => `lib/tarball${suffix}.ts`);
    const base = [...full, ...elsewhere];

    const [problem] = crowdedFolderProblems(base, [...base, ...family], 'origin/main');

    expect(problem?.message).toContain('summaryA.ts');
    expect(problem?.message).not.toContain('tarballA.ts');
  });
});
