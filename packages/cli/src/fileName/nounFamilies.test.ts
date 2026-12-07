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
    const families = nounFamilies([
      ...tarball,
      'src/github/github.ts',
      'src/github/tarball.fixture.ts',
    ]);

    expect(families).toEqual([{ folder: 'src/github', noun: 'tarball', files: tarball }]);
  });

  it('matches the noun of a PascalCase file to the same noun in camelCase', () => {
    const files = ['src/Pane.tsx', 'src/paneHeader.ts', 'src/paneLabel.ts', 'src/PaneMenu.tsx'];
    const families = nounFamilies(files);

    expect(families.map(({ noun }) => noun)).toEqual(['pane']);
  });

  it('reads a run of capitals as one word', () => {
    const files = [
      'src/HTTPClient.ts',
      'src/HTTPServer.ts',
      'src/HTMLParser.ts',
      'src/HTMLWriter.ts',
    ];

    expect(nounFamilies(files)).toEqual([]);
  });

  it('keeps a family whose folder exists only in another case', () => {
    const files = tarball.map((path) => path.replace('github/', 'ui/'));
    const families = nounFamilies([...files, 'src/UI/tarball/run.sh']);

    expect(families.map(({ folder }) => folder)).toEqual(['src/ui']);
  });

  it.each([
    {
      name: 'three production files and a fixture',
      files: [...tarball.slice(0, 3), 'src/github/tarballHeader.fixture.ts'],
    },
    {
      name: 'tests that share the noun',
      files: [...tarball.slice(0, 3), 'src/github/tarballHeader.test.ts'],
    },
    { name: 'a family beside its folder', files: [...tarball, 'src/github/tarball/run.sh'] },
    {
      name: 'a family in a folder with its noun',
      files: tarball.map((path) => path.replace('github/', 'tarball/')),
    },
    {
      name: 'four files spread over two folders',
      files: [...tarball.slice(0, 2), 'src/other/tarballA.ts', 'src/other/tarballB.ts'],
    },
  ])('ignores $name', ({ files }) => {
    expect(nounFamilies(files)).toEqual([]);
  });
});
