import type { Problem } from '../rule/problem.ts';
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

// A property test and an example test of one name are two cases. One never replaces the other, so a
// `prop` call that is no test cannot hide a deleted example test.
const caseKey = ({ kind, name }: CaseDeclaration): string => `${kind} ${name}`;

const countCases = (cases: readonly CaseDeclaration[]): Map<string, number> => {
  const counts = new Map<string, number>();

  for (const declaration of cases) {
    const key = caseKey(declaration);

    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return counts;
};

// Takes one count of the case, and tells whether there was one to take.
const takeCase = (counts: Map<string, number>, declaration: CaseDeclaration): boolean => {
  const key = caseKey(declaration);
  const count = counts.get(key) ?? 0;

  if (count === 0) {
    return false;
  }

  counts.set(key, count - 1);

  return true;
};

// Pairs each base case with a current case of the same kind and name in the same file. The base
// cases left over are deleted, and the current cases left over are added.
const compareCases = (files: readonly ComparedFile[]) => {
  const deleted: DeletedCase[] = [];
  const added = new Map<string, number>();

  for (const { base, current: currentPath, baseText, currentText } of files) {
    const current = countCases(caseDeclarations(currentText ?? '', currentPath));

    for (const declaration of caseDeclarations(baseText ?? '', base)) {
      if (!takeCase(current, declaration)) {
        deleted.push({ ...declaration, path: base });
      }
    }

    for (const [key, count] of current) {
      added.set(key, (added.get(key) ?? 0) + count);
    }
  }

  return { deleted, added };
};

const deletedCaseProblems = (files: readonly ComparedFile[], reference: string): Problem[] => {
  const { deleted, added } = compareCases(files);
  const kept = deleted.filter((declaration) => !takeCase(added, declaration));

  return kept.map(({ path, name, line }) => ({
    rule: 'weakened-test',
    path,
    pullRequestOnly: true,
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
