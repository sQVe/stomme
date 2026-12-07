import { posix } from 'node:path';

import { isProduction, stemOf } from './sourceFiles.ts';

export interface NounFamily {
  readonly folder: string;
  readonly noun: string;
  readonly files: readonly string[];
}

const familySize = 4;

const firstWord = /^[A-Za-z][a-z\d]*/u;

// The first camelCase word of the file name, in lower case.
const nounOf = (path: string): string => (firstWord.exec(stemOf(path))?.[0] ?? '').toLowerCase();

const familyKey = (path: string): string => posix.join(posix.dirname(path), nounOf(path));

// Every folder that holds a file, at any depth, in lower case.
const folderNamesOf = (files: readonly string[]): Set<string> => {
  const folders = new Set<string>();

  for (const path of files) {
    for (let folder = posix.dirname(path); folder !== '.'; folder = posix.dirname(folder)) {
      folders.add(folder.toLowerCase());
    }
  }

  return folders;
};

export const nounFamilies = (files: readonly string[]): NounFamily[] => {
  const folderNames = folderNamesOf(files);
  const named = files.filter((path) => isProduction(path) && nounOf(path) !== '');
  const groups = Map.groupBy(named, familyKey);
  const families: NounFamily[] = [];

  for (const [key, members] of groups) {
    const folder = posix.dirname(key);
    const noun = posix.basename(key);
    const sitsInItsFolder = posix.basename(folder).toLowerCase() === noun;
    const hasFolder = folderNames.has(key.toLowerCase());

    if (members.length >= familySize && !sitsInItsFolder && !hasFolder) {
      families.push({ folder, noun, files: members });
    }
  }

  return families;
};
