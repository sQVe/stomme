import type { Problem } from '../problem.ts';
import type { AddedLine } from './changes.ts';
import { addedMarker, caseDeclarations } from './forms.ts';
import type { CaseDeclaration } from './forms.ts';

export interface ComparedFile {
  readonly base: string;
  readonly current: string;
  // `undefined` when the file does not exist on that side.
  readonly baseText: string | undefined;
  readonly currentText: string | undefined;
  readonly added: readonly AddedLine[];
}

interface DeletedCase extends CaseDeclaration {
  readonly path: string;
}

export const deletedTestsLabel = 'stomme:deleted-tests';

const markerMessages = {
  skip: (marker: string) => `adds the test skip \`${marker}\`; keep the test running`,
  suppression: (marker: string) =>
    `adds the suppression \`${marker}\`; fix the finding instead of hiding it`,
};

const markerProblems = ({ current, added }: ComparedFile): Problem[] =>
  added.flatMap(({ line, text }) => {
    const marker = addedMarker(text);

    if (marker === undefined) {
      return [];
    }

    const message = markerMessages[marker.kind](marker.marker);

    return [{ rule: 'weakened-test', path: current, line, message }];
  });

const countNames = (cases: readonly CaseDeclaration[]): Map<string, number> => {
  const counts = new Map<string, number>();

  for (const { name } of cases) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }

  return counts;
};

// Takes one count of the name, and tells whether there was one to take.
const takeName = (counts: Map<string, number>, name: string): boolean => {
  const count = counts.get(name) ?? 0;

  if (count === 0) {
    return false;
  }

  counts.set(name, count - 1);

  return true;
};

// Pairs each base case with a current case of the same name in the same file. The base cases left
// over are deleted, and the current cases left over are added.
const compareCases = (files: readonly ComparedFile[]) => {
  const deleted: DeletedCase[] = [];
  const added = new Map<string, number>();

  for (const { base, current: currentPath, baseText, currentText } of files) {
    const current = countNames(caseDeclarations(currentText ?? '', currentPath));

    for (const declaration of caseDeclarations(baseText ?? '', base)) {
      if (!takeName(current, declaration.name)) {
        deleted.push({ ...declaration, path: base });
      }
    }

    for (const [name, count] of current) {
      added.set(name, (added.get(name) ?? 0) + count);
    }
  }

  return { deleted, added };
};

const deletedCaseProblems = (files: readonly ComparedFile[], reference: string): Problem[] => {
  const { deleted, added } = compareCases(files);
  const kept = deleted.filter(({ name }) => !takeName(added, name));

  return kept.map(({ path, name, line }) => ({
    rule: 'weakened-test',
    path,
    message: `deletes the test case \`${name}\` declared on line ${line} where the change forked from \`${reference}\`; keep the case, or label the pull request \`${deletedTestsLabel}\` when its behavior is gone`,
  }));
};

// A label on the pull request approves deleted cases only. Skips and suppressions stay reported.
export const weakenedTestProblems = (
  files: readonly ComparedFile[],
  reference: string,
  deletionsApproved: boolean,
): Problem[] => {
  const markers = files.flatMap((file) => markerProblems(file));
  const deletions = deletionsApproved ? [] : deletedCaseProblems(files, reference);

  return [...markers, ...deletions];
};
