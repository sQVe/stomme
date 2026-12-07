import { describe, expect, it } from 'vitest';

import type { Problem } from '../problem.ts';
import {
  entryOutsideProblems,
  folderNounProblems,
  indexFileProblems,
  testFileNameProblems,
} from './problems.ts';

const found = (problems: readonly Problem[]) =>
  problems.map(({ path, rule, key }) => [path, rule, key]);

// The file name rules read the files only.
const treeOf = (files: readonly string[]) => ({ files, folders: [] });

describe('folderNounProblems', () => {
  it('reports a production file that repeats its folder name before a capital', () => {
    const tree = treeOf(['src/horse/horse.ts', 'src/horse/horseSaddle.ts']);
    const problems = folderNounProblems(tree);

    expect(found(problems)).toEqual([
      ['src/horse/horseSaddle.ts', 'folder-noun-repeat', 'horseSaddle.ts'],
    ]);
  });

  it.each([
    { name: 'the entry file', file: 'src/horse/horse.ts' },
    { name: 'a name without the folder noun', file: 'src/horse/saddle.ts' },
    { name: 'a longer word that starts with the noun', file: 'src/horse/horseshoe.ts' },
    { name: 'a capitalized component', file: 'src/help/HelpScreen.tsx' },
    { name: 'an owner behavior test', file: 'src/horse/horseSaddle.test.ts' },
    { name: 'a fixture file', file: 'src/horse/horseSaddle.fixture.ts' },
    { name: 'a helper in a tests folder', file: 'tests/tests/testsHelper.ts' },
    { name: 'a file at the root', file: 'rootFile.ts' },
  ])('accepts $name', ({ file }) => {
    expect(folderNounProblems(treeOf([file]))).toEqual([]);
  });
});

describe('entryOutsideProblems', () => {
  it('reports a file beside its folder when the folder has no entry file', () => {
    const problems = entryOutsideProblems(treeOf(['src/host.ts', 'src/host/timing.ts']));

    expect(found(problems)).toEqual([['src/host.ts', 'entry-outside-folder', 'host.ts']]);
  });

  it.each([
    { name: 'a folder with its own entry', files: ['src/cli.ts', 'src/cli/cli.tsx'] },
    {
      name: 'a folder whose entry is JavaScript',
      files: ['src/host.ts', 'src/host/host.js', 'src/host/timing.ts'],
    },
    { name: 'a folder with only tests', files: ['src/host.ts', 'src/host/host.test.ts'] },
    { name: 'a folder with only nested folders', files: ['src/host.ts', 'src/host/a/a.ts'] },
    { name: 'a test beside the folder', files: ['src/host.test.ts', 'src/host/timing.ts'] },
    { name: 'a file with another name', files: ['src/guest.ts', 'src/host/timing.ts'] },
  ])('accepts $name', ({ files }) => {
    expect(entryOutsideProblems(treeOf(files))).toEqual([]);
  });
});

describe('indexFileProblems', () => {
  it.each(['src/kit/index.ts', 'src/index.tsx'])('reports %s', (path) => {
    const name = path.split('/').at(-1);

    expect(found(indexFileProblems(treeOf([path])))).toEqual([[path, 'no-index-file', name]]);
  });

  it.each(['src/indexes.ts', 'src/index.test.ts', 'src/index.md'])('accepts %s', (path) => {
    expect(indexFileProblems(treeOf([path]))).toEqual([]);
  });
});

describe('testFileNameProblems', () => {
  it('reports a test whose owner is not beside it', () => {
    const problems = testFileNameProblems(treeOf(['src/report.ts', 'src/missing.test.ts']));

    expect(found(problems)).toEqual([['src/missing.test.ts', 'test-file-name', 'missing.test.ts']]);
  });

  it.each([
    { name: 'a test named after its owner', files: ['src/report.ts', 'src/report.test.ts'] },
    { name: 'a behavior test', files: ['src/report.ts', 'src/reportIncomplete.test.ts'] },
    { name: 'a component test', files: ['src/List.tsx', 'src/List.test.tsx'] },
    { name: 'an owner of another type', files: ['src/preview.sh', 'src/previewShell.test.ts'] },
    {
      name: 'an integration test',
      files: ['src/report.ts', 'src/report.integration.test.ts'],
    },
    { name: 'a test in a tests folder', files: ['tests/flow.test.ts'] },
  ])('accepts $name', ({ files }) => {
    expect(testFileNameProblems(treeOf(files))).toEqual([]);
  });

  it.each([
    { name: 'a lower-case continuation', files: ['src/report.ts', 'src/reporting.test.ts'] },
    { name: 'another test as owner', files: ['src/report.test.ts', 'src/reportX.test.ts'] },
    { name: 'an owner in another folder', files: ['lib/report.ts', 'src/report.test.ts'] },
  ])('reports $name', ({ files }) => {
    const rules = testFileNameProblems(treeOf(files)).map(({ rule }) => rule);

    expect(rules).toContain('test-file-name');
  });
});
