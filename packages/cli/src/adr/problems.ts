import type { Problem } from '../rule/problem.ts';
import { hasKebabSlug, headingTitle } from './file.ts';
import type { AdrEntry, AdrFile } from './file.ts';
import { readAdrIndex } from './indexEntries.ts';
import type { AdrIndex } from './indexEntries.ts';

export const indexFile = 'README.md';

const fileNameProblems = (folder: string, entries: readonly AdrEntry[]): Problem[] =>
  entries
    .filter((entry) => entry.kind === 'misnamed' || !hasKebabSlug(entry.name))
    .map(({ name }) => ({
      rule: 'adr-file-name',
      path: `${folder}/${name}`,
      message: `\`${name}\` is not named \`NNNN-slug.md\`: four digits, a dash, and a kebab-case slug`,
    }));

const duplicateNumberProblems = (folder: string, files: readonly AdrFile[]): Problem[] => {
  const filesByNumber = Map.groupBy(files, (file) => file.number);

  return files.flatMap((file): Problem[] => {
    const sharing = filesByNumber.get(file.number) ?? [];

    if (sharing.length === 1) {
      return [];
    }

    const names = sharing.map((other) => other.name).join(', ');

    return [
      {
        rule: 'adr-duplicate-number',
        path: `${folder}/${file.name}`,
        message: `ADR number ${file.number} is used by ${names}`,
      },
    ];
  });
};

const fileProblems = (folder: string, file: AdrFile, index: AdrIndex): Problem[] => {
  const path = `${folder}/${file.name}`;
  const indexPath = `${folder}/${indexFile}`;
  const title = headingTitle(file);
  const listed = index.entries.filter((entry) => entry.file === file.name);
  const problems: Problem[] = [];

  if (title === undefined) {
    problems.push({
      rule: 'adr-heading',
      path,
      message: `the first heading must be the level-one heading \`ADR ${file.number}: Title\``,
    });
  }

  if (index.retiredNumbers.has(file.number)) {
    problems.push({
      rule: 'adr-retired-number',
      path,
      message: `number ${file.number} is listed as retired in ${indexPath}`,
    });
  }

  if (listed.length !== 1) {
    problems.push({
      rule: 'adr-index-count',
      path: indexPath,
      message: `lists ${file.name} ${listed.length} times; list it once`,
      line: listed[1]?.line,
    });
  }

  if (title === undefined) {
    return problems;
  }

  const expected = `${file.number}: ${title}`;

  for (const entry of listed) {
    if (entry.label !== expected) {
      problems.push({
        rule: 'adr-index-label',
        path: indexPath,
        message: `labels ${file.name} as \`${entry.label}\`; use \`${expected}\``,
        line: entry.line,
      });
    }
  }

  return problems;
};

const missingFileProblems = (
  folder: string,
  files: readonly AdrFile[],
  index: AdrIndex,
): Problem[] => {
  const names = new Set(files.map((file) => file.name));
  const missing = index.entries.filter((entry) => !names.has(entry.file));
  const firstListings = Map.groupBy(missing, (entry) => entry.file);

  return [...firstListings.keys()].toSorted().map((file) => ({
    rule: 'adr-index-missing-file',
    path: `${folder}/${indexFile}`,
    message: `lists ${file}, which does not exist`,
    line: firstListings.get(file)?.[0]?.line,
  }));
};

const strayLinkProblems = (folder: string, index: AdrIndex): Problem[] =>
  index.strayLinks.map((link) => ({
    rule: 'adr-index-entry',
    path: `${folder}/${indexFile}`,
    message: `has a link in the Index section that is not a list entry \`[NNNN: Title](./NNNN-slug.md)\` on its own: ${link.source}`,
    line: link.line,
  }));

const plainItemProblems = (folder: string, index: AdrIndex): Problem[] =>
  index.plainItems.map((item) => ({
    rule: 'adr-index-entry',
    path: `${folder}/${indexFile}`,
    message: `has a list item in the Index section with no link; write it as \`[NNNN: Title](./NNNN-slug.md)\`: ${item.source}`,
    line: item.line,
  }));

export const findAdrProblems = (
  folder: string,
  entries: readonly AdrEntry[],
  indexText: string,
): Problem[] => {
  const index = readAdrIndex(indexText);
  const files = entries.filter((entry) => entry.kind === 'adr');

  return [
    ...fileNameProblems(folder, entries),
    ...duplicateNumberProblems(folder, files),
    ...files.flatMap((file) => fileProblems(folder, file, index)),
    ...missingFileProblems(folder, files, index),
    ...strayLinkProblems(folder, index),
    ...plainItemProblems(folder, index),
  ];
};
