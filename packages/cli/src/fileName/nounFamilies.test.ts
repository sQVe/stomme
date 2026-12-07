import { describe, expect, it } from 'vitest';

import { nounFamilies } from './nounFamilies.ts';

const tarball = [
  'src/github/tarball.ts',
  'src/github/tarballBlocks.ts',
  'src/github/tarballDownload.ts',
  'src/github/tarballHeader.ts',
];

describe('nounFamilies', () => {
  it('reports four production files in one folder that share their first word', () => {
    const families = nounFamilies({
      files: [...tarball, 'src/github/github.ts', 'src/github/tarball.fixture.ts'],
      folders: ['src', 'src/github'],
    });

    expect(families).toEqual([{ folder: 'src/github', noun: 'tarball', files: tarball }]);
  });

  it('matches the noun of a PascalCase file to the same noun in camelCase', () => {
    const files = ['src/Pane.tsx', 'src/paneHeader.ts', 'src/paneLabel.ts', 'src/PaneMenu.tsx'];
    const families = nounFamilies({ files, folders: ['src'] });

    expect(families.map(({ noun }) => noun)).toEqual(['pane']);
  });

  it.each([
    {
      name: 'three production files and a fixture',
      files: [...tarball.slice(0, 3), 'src/github/tarballHeader.fixture.ts'],
      folders: ['src/github'],
    },
    {
      name: 'tests that share the noun',
      files: [...tarball.slice(0, 3), 'src/github/tarballHeader.test.ts'],
      folders: ['src/github'],
    },
    { name: 'a family beside its folder', files: tarball, folders: ['src/github/tarball'] },
    {
      name: 'a family in a folder with its noun',
      files: tarball.map((path) => path.replace('github/', 'tarball/')),
      folders: ['src/tarball'],
    },
    {
      name: 'four files spread over two folders',
      files: [...tarball.slice(0, 2), 'src/other/tarballA.ts', 'src/other/tarballB.ts'],
      folders: ['src/github', 'src/other'],
    },
  ])('ignores $name', ({ files, folders }) => {
    expect(nounFamilies({ files, folders })).toEqual([]);
  });
});
