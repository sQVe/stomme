import { posix } from 'node:path';

import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';

import { configFile } from './config/config.ts';
import type { ModuleRow } from './config/configText.ts';
import { pathKind } from './pathKind.ts';
import type { PathKind } from './pathKind.ts';
import type { Problem } from './problem.ts';

interface ExpectedPath {
  path: string;
  kind: PathKind;
}

const sourceExtensions = ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'];

const entryOf = (folder: string) => posix.join(folder, posix.basename(folder));

const pathsOf = (row: ModuleRow): ExpectedPath[] => {
  if (row.kind === 'file') {
    return [{ path: row.path, kind: 'file' }];
  }

  const folder: ExpectedPath = { path: row.path, kind: 'directory' };

  if (row.kind === 'open') {
    return [folder];
  }

  return [folder, ...row.public.map((path) => ({ path, kind: 'file' as const }))];
};

const problemOf = (row: ModuleRow, { path, kind }: ExpectedPath): Problem => {
  const expected = kind === 'file' ? 'an existing file' : 'an existing folder';

  return {
    rule: 'module-row-path',
    path: configFile,
    message: `has a module \`${row.name}\` with the path \`${path}\`, which is not ${expected}`,
    key: `${row.name}:${path}`,
  };
};

const entryProblem = (root: string, row: ModuleRow) =>
  Effect.gen(function* () {
    if (row.kind !== 'closed') {
      return undefined;
    }

    const entry = entryOf(row.path);

    const candidates = sourceExtensions.map((extension) =>
      posix.join(root, `${entry}.${extension}`),
    );

    const kinds = yield* Effect.all(candidates.map((path) => pathKind(path)));

    if (kinds.includes('file')) {
      return undefined;
    }

    return {
      rule: 'folder-module-entry',
      path: configFile,
      message: `has a closed module \`${row.name}\` without its entry file \`${entry}.ts\``,
      key: row.name,
    } satisfies Problem;
  });

const rowProblems = (root: string, row: ModuleRow) =>
  Effect.gen(function* () {
    const expected = pathsOf(row);
    const kinds = yield* Effect.all(expected.map(({ path }) => pathKind(posix.join(root, path))));
    const missing = expected.filter((path, index) => kinds[index] !== path.kind);

    if (missing.some(({ kind }) => kind === 'directory')) {
      return missing.map((path) => problemOf(row, path));
    }

    const entry = yield* entryProblem(root, row);

    return [
      ...missing.map((path) => problemOf(row, path)),
      ...(entry === undefined ? [] : [entry]),
    ];
  });

export const checkModuleRowPaths = (
  root: string,
  modules: readonly ModuleRow[],
): Effect.Effect<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.map(Effect.all(modules.map((row) => rowProblems(root, row))), (problems) =>
    problems.flat(),
  );
