import { posix } from 'node:path';

import { sourceExtensions } from '../config/text.ts';
import type { Problem } from '../problem.ts';
import { isInTestsFolder, isProduction, stemOf } from './sourceFiles.ts';

const startsWithCapital = /^[A-Z]/u;

// The same entry file names that `folder-module-entry` accepts for a module row.
const isEntry = (path: string): boolean => {
  const name = posix.basename(path);
  const folder = posix.basename(posix.dirname(path));

  return sourceExtensions.some((extension) => name === `${folder}.${extension}`);
};

// `horseSaddle` extends `horse`, while `horseshoe` is another word.
const extendsName = (stem: string, name: string): boolean =>
  stem.startsWith(name) && startsWithCapital.test(stem.slice(name.length));

const repeatsFolderNoun = (path: string): boolean =>
  extendsName(stemOf(path), posix.basename(posix.dirname(path)));

const fileProblem = (rule: Problem['rule'], path: string, message: string): Problem => ({
  rule,
  path,
  message,
  key: posix.basename(path),
});

const folderNounProblem = (path: string): Problem => {
  const folder = posix.basename(posix.dirname(path));

  return fileProblem(
    'folder-noun-repeat',
    path,
    `repeats its folder's name \`${folder}\`; drop it from the file name`,
  );
};

export const folderNounProblems = (files: readonly string[]): Problem[] =>
  files
    .filter((path) => isProduction(path) && repeatsFolderNoun(path))
    .map((path) => folderNounProblem(path));

const entryOutsideProblem = (path: string): Problem =>
  fileProblem(
    'entry-outside-folder',
    path,
    `sits beside its folder \`${stemOf(path)}/\`; move it into the folder as its entry file`,
  );

export const entryOutsideProblems = (files: readonly string[]): Problem[] => {
  const production = files.filter((path) => isProduction(path));
  const productionFolders = new Set(production.map((path) => posix.dirname(path)));
  const entries = files.filter((path) => isEntry(path));
  const entryFolders = new Set(entries.map((path) => posix.dirname(path)));

  const isOutsideItsFolder = (path: string) => {
    const folder = posix.join(posix.dirname(path), stemOf(path));

    return productionFolders.has(folder) && !entryFolders.has(folder);
  };

  return production.filter((path) => isOutsideItsFolder(path)).map(entryOutsideProblem);
};

const indexFile = new RegExp(`^index\\.(?:${sourceExtensions.join('|')})$`, 'u');

export const indexFileProblems = (files: readonly string[]): Problem[] =>
  files
    .filter((path) => indexFile.test(posix.basename(path)))
    .map((path) =>
      fileProblem('no-index-file', path, 'is an index file; name it after its folder'),
    );

const testFile = new RegExp(`\\.test\\.(?:${sourceExtensions.join('|')})$`, 'u');

const isUnitTest = (path: string): boolean =>
  testFile.test(posix.basename(path)) && !isInTestsFolder(path);

// `report.test.ts` and `reportIncomplete.test.ts` both belong to `report`.
const isOwnedBy = (testStem: string, ownerStem: string): boolean =>
  testStem === ownerStem || extendsName(testStem, ownerStem);

// A file name with at most one dot can own a test. Tests, fixtures and other support files have two
// dots, and a dotfile has no stem, so none of them owns a test.
const canOwnTest = (path: string): boolean => {
  const name = posix.basename(path);

  return stemOf(path) !== '' && name.split('.').length <= 2;
};

// The stems of the files that can own a test, by folder.
const ownerStemsByFolder = (files: readonly string[]): Map<string, string[]> => {
  const owners = files.filter((path) => canOwnTest(path));

  const byFolder = Map.groupBy(owners, (path) => posix.dirname(path));

  return new Map([...byFolder].map(([folder, paths]) => [folder, paths.map(stemOf)]));
};

export const testFileNameProblems = (files: readonly string[]): Problem[] => {
  const ownerStems = ownerStemsByFolder(files);

  const hasOwner = (path: string) => {
    const stems = ownerStems.get(posix.dirname(path)) ?? [];

    return stems.some((stem) => isOwnedBy(stemOf(path), stem));
  };

  return files
    .filter((path) => isUnitTest(path) && !hasOwner(path))
    .map((path) => fileProblem('test-file-name', path, 'is not named after a file beside it'));
};
