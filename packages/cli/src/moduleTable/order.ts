import { configFile } from '../config/config.ts';
import type { Problem } from '../rule/problem.ts';
import type { ModuleRow } from './moduleTable.ts';

const listProblem = (
  name: string,
  field: 'imports' | 'public',
  values: readonly string[],
  identities = values,
): Problem | undefined => {
  const prefix = `has a module \`${name}\` whose \`${field}\` list`;

  const problem = {
    rule: 'module-table-order',
    path: configFile,
    key: `${name}:${field}`,
  } as const;

  if (new Set(identities).size !== values.length) {
    return { ...problem, message: `${prefix} contains duplicates. List each entry once.` };
  }

  const unsorted = values.some((value, index) => {
    const previous = values[index - 1];

    return previous !== undefined && value < previous;
  });

  const correction = field === 'public' ? 'Sort paths as written.' : 'Sort entries by name.';

  return unsorted ? { ...problem, message: `${prefix} is unsorted. ${correction}` } : undefined;
};

export const checkModuleTableOrder = (rows: readonly ModuleRow[]): Problem[] => {
  const problems: Problem[] = [];
  let previous: string | undefined;

  for (const row of rows) {
    const { name, imports } = row;

    if (previous !== undefined && name < previous) {
      problems.push({
        rule: 'module-table-order',
        path: configFile,
        message: `has a module \`${name}\` that sorts before \`${previous}\`. Sort module rows by name.`,
        key: `${name}:row`,
      });
    }

    previous = name;

    const importsProblem = listProblem(name, 'imports', imports);
    const publicFiles = row.kind === 'closed' ? row.public : [];
    const writtenPaths = publicFiles.map(({ written }) => written);
    const normalizedPaths = publicFiles.map(({ path }) => path);
    const publicProblem = listProblem(name, 'public', writtenPaths, normalizedPaths);

    if (importsProblem !== undefined) {
      problems.push(importsProblem);
    }

    if (publicProblem !== undefined) {
      problems.push(publicProblem);
    }
  }

  return problems;
};
