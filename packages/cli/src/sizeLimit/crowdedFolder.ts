import { posix } from 'node:path';

import { nounFamilies } from '../fileName/fileName.ts';
import type { Problem } from '../rule/problem.ts';
import { growthOverLimit } from './growth.ts';

export const folderLimit = 20;

const countedFile = /\.(?:[cm]?[jt]s|[jt]sx|css)$/u;

const declarationFile = /\.d\.[cm]?ts$/u;

const isCounted = (path: string): boolean => countedFile.test(path) && !declarationFile.test(path);

// The part before the first dot, in lower case, so `Menu.ts`, `Menu.test.ts` and `menu.css` are one
// name.
const nameOf = (path: string): string => (posix.basename(path).split('.')[0] ?? '').toLowerCase();

const nameCounts = (files: readonly string[]): Map<string, number> => {
  const namesByFolder = new Map<string, Set<string>>();

  for (const path of files) {
    const name = nameOf(path);

    if (isCounted(path) && name !== '') {
      const folder = posix.dirname(path);
      const names = namesByFolder.get(folder) ?? new Set<string>();

      names.add(name);
      namesByFolder.set(folder, names);
    }
  }

  return new Map([...namesByFolder].map(([folder, names]) => [folder, names.size]));
};

const familyHint = (folder: string, files: readonly string[]): string => {
  const families = nounFamilies(files).filter((family) => family.folder === folder);

  if (families.length === 0) {
    return '';
  }

  const groups = families.map((family) => {
    const names = family.files.map((path) => `\`${posix.basename(path)}\``).join(', ');

    return `\`${family.noun}\` (${names})`;
  });

  return `; these files share a first word: ${groups.join('; ')}`;
};

export const crowdedFolderProblems = (
  baseFiles: readonly string[],
  currentFiles: readonly string[],
  reference: string,
): Problem[] =>
  growthOverLimit(nameCounts(baseFiles), nameCounts(currentFiles), () => folderLimit).map(
    ({ path, before, count, limit }) => ({
      rule: 'crowded-folder',
      path,
      message: `has ${count} names, up from ${before} where the change forked from \`${reference}\`, and the limit is ${limit}; move files that belong together into a folder named for their owner or purpose${familyHint(path, currentFiles)}`,
    }),
  );
