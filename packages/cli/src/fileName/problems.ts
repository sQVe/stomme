import { posix } from 'node:path';

import { sourceExtensions } from '../config/text.ts';
import type { Problem } from '../problem.ts';
import { isInTestsFolder, isProduction, isTypeScript, stemOf } from './sourceFiles.ts';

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

const isTest = (path: string): boolean => testFile.test(posix.basename(path));

const isUnitTest = (path: string): boolean => isTest(path) && !isInTestsFolder(path);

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

const catchAllNames = new Set(['shared', 'utils', 'helpers', 'common', 'types']);

// Every folder above the file, up to the root.
const foldersOf = (path: string): string[] => {
  const folders: string[] = [];

  for (let folder = posix.dirname(path); folder !== '.'; folder = posix.dirname(folder)) {
    folders.push(folder);
  }

  return folders;
};

const catchAllFileProblem = (path: string): Problem =>
  fileProblem(
    'typescript-catch-all-name',
    path,
    `names the file \`${posix.basename(path)}\` after a catch-all; name it after its owner`,
  );

const catchAllFolderProblem = (folder: string): Problem => {
  const name = posix.basename(folder);

  return {
    rule: 'typescript-catch-all-name',
    path: folder,
    message: `names the folder \`${name}\` after a catch-all; name it after its owner`,
    key: name,
  };
};

const isCatchAllFile = (path: string): boolean => catchAllNames.has(stemOf(path));

const isCatchAllFolder = (folder: string): boolean => catchAllNames.has(posix.basename(folder));

export const catchAllNameProblems = (files: readonly string[]): Problem[] => {
  const typeScript = files.filter((path) => isTypeScript(path));
  const folders = new Set(typeScript.flatMap((path) => foldersOf(path)));

  const catchAllFiles = typeScript.filter((path) => isCatchAllFile(path));
  const catchAllFolders = [...folders].filter((folder) => isCatchAllFolder(folder));

  return [
    ...catchAllFiles.map((path) => catchAllFileProblem(path)),
    ...catchAllFolders.toSorted().map((folder) => catchAllFolderProblem(folder)),
  ];
};

const camelCase = /^[a-z][\dA-Za-z]*$/u;

const pascalCase = /^[A-Z][\dA-Za-z]*$/u;

const isPascalCase = (path: string): boolean => pascalCase.test(stemOf(path));

// The files whose text `fileCaseProblems` needs: a PascalCase file passes only when it exports a
// class of its own name, or when a selected layer names components with its extension in
// PascalCase.
// When a selected layer names `.tsx` components in PascalCase, `.tsx` files follow that layer's
// rule.
const followsJsxLayer = (path: string, extensions: ReadonlySet<string>): boolean =>
  extensions.has('.tsx') && path.endsWith('.tsx');

const isComponentFile = (path: string, extensions: ReadonlySet<string>): boolean =>
  extensions.has(posix.extname(path)) && canOwnTest(path);

const isCaseChecked = (path: string, extensions: ReadonlySet<string>): boolean =>
  isTypeScript(path) && !followsJsxLayer(path, extensions);

const needsClassExport = (path: string, extensions: ReadonlySet<string>): boolean =>
  isPascalCase(path) && !isTest(path) && !isComponentFile(path, extensions);

export const classCandidates = (
  files: readonly string[],
  extensions: ReadonlySet<string>,
): string[] =>
  files.filter((path) => isCaseChecked(path, extensions) && needsClassExport(path, extensions));

// The stem is PascalCase, so it holds no character a pattern would read as syntax.
export const exportsOwnClass = (path: string, text: string): boolean =>
  new RegExp(
    `\\bexport\\s+(?:default\\s+)?(?:abstract\\s+)?class\\s+${stemOf(path)}(?![\\w$])`,
    'u',
  ).test(text);

const fileCaseProblem = (path: string): Problem =>
  fileProblem(
    'typescript-file-case',
    path,
    `names the file \`${posix.basename(path)}\`; use camelCase, or PascalCase for a file that exports one class`,
  );

const ownsTest = (owner: string, test: string): boolean =>
  !isTest(owner) &&
  posix.dirname(owner) === posix.dirname(test) &&
  isOwnedBy(stemOf(test), stemOf(owner));

// `classFiles` holds the files that export a class named after their stem.
export const fileCaseProblems = (
  files: readonly string[],
  classFiles: ReadonlySet<string>,
  extensions: ReadonlySet<string>,
): Problem[] => {
  const checked = files.filter((path) => isCaseChecked(path, extensions));

  // A test of a PascalCase class or layer component may share its owner's PascalCase name.
  const components = files.filter((path) => isComponentFile(path, extensions));
  const classOwners = [...classFiles].filter((path) => canOwnTest(path));
  const pascalOwners = [...classOwners, ...components];
  const hasPascalOwner = (test: string) => pascalOwners.some((owner) => ownsTest(owner, test));

  const passes = (path: string) => {
    if (camelCase.test(stemOf(path))) {
      return true;
    }

    if (!isPascalCase(path)) {
      return false;
    }

    if (isTest(path)) {
      return hasPascalOwner(path);
    }

    return classFiles.has(path) || isComponentFile(path, extensions);
  };

  return checked.filter((path) => !passes(path)).map((path) => fileCaseProblem(path));
};
