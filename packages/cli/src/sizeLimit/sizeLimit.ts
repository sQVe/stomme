import { Effect } from 'effect';
import type { PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { configFile } from '../config/config.ts';
import type { LargeFile } from '../config/text.ts';
import { isInSkippedFolder, isTypeScript } from '../fileName/fileName.ts';
import { runGit } from '../git/git.ts';
import type { Problem } from '../rule/problem.ts';
import { crowdedFolderProblems } from './crowdedFolder.ts';
import { largeFileProblems } from './largeFile.ts';

// One `ls-tree -z` entry of a regular file. Links and submodules have other modes.
const treeFile = /^100\d{3} blob [\da-f]+\t(?<path>.*)$/su;

const treePaths = (output: string): string[] => {
  const paths = output.split('\0').flatMap((entry) => treeFile.exec(entry)?.groups?.path ?? []);

  return paths.filter((path) => !isInSkippedFolder(path));
};

// Every line matches the empty pattern, so the count of matching lines is the length of the file.
// The configuration and flags keep a user's Git settings from changing the output.
const countLines = [
  '-c',
  'grep.fullName=false',
  'grep',
  '--no-color',
  '--no-recurse-submodules',
  '--text',
  '--count',
  '--null',
];

const typeScriptFiles = ['--', '*.ts', '*.tsx', '*.mts', '*.cts'];

// Reads `<prefix><path>\0<count>` lines, and keeps the known TypeScript sources. A path may hold a
// line break.
const readLineCounts = (output: string, prefix: string, known: ReadonlySet<string>) => {
  const counts = new Map<string, number>();

  for (const [, name = '', count] of output.matchAll(/(?<name>[^\0]+)\0(?<count>\d+)\n/gu)) {
    const path = name.slice(prefix.length);

    if (known.has(path) && isTypeScript(path)) {
      counts.set(path, Number(count));
    }
  }

  return counts;
};

// `git grep` exits 1 when no file has a line.
const canCount = (exitCode: number): boolean => exitCode === 0 || exitCode === 1;

// Compares the project with the commit the change forked from. `files` are the project's files from
// `readSourceFiles`, which also lists files that Git ignores, such as build output. Those have no
// counterpart in the commit, so they do not count.
export const checkSizeLimits = Effect.fn('checkSizeLimits')(function* (
  root: string,
  files: readonly string[],
  largeFiles: readonly LargeFile[],
  commit: string,
  reference: string,
): Effect.fn.Return<
  Problem[],
  PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
> {
  const [tree, listed, baseLines, trackedLines, otherLines] = yield* Effect.all(
    [
      runGit(root, ['ls-tree', '-r', '-z', commit]),
      runGit(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']),
      runGit(root, [...countLines, '-e', '', commit, ...typeScriptFiles]),
      runGit(root, [...countLines, '-e', '', ...typeScriptFiles]),
      // Leaves out a tracked file that Git would ignore, so it cannot replace the count above.
      runGit(root, [...countLines, '--untracked', '-e', '', ...typeScriptFiles]),
    ],
    { concurrency: 'unbounded' },
  );

  const message = `cannot compare the working tree with \`${reference}\``;

  if (tree.exitCode !== 0 || listed.exitCode !== 0) {
    return [{ rule: 'crowded-folder', path: reference, message }];
  }

  if (![baseLines, trackedLines, otherLines].every(({ exitCode }) => canCount(exitCode))) {
    return [{ rule: 'large-file', path: reference, message }];
  }

  const baseFiles = treePaths(tree.stdout);

  // The commit has no project here to compare with: this change adopts stomme or moves the project.
  if (!baseFiles.includes(configFile)) {
    return [];
  }

  const listedPaths = new Set(listed.stdout.split('\0'));
  const currentFiles = files.filter((path) => listedPaths.has(path));
  const known = new Set(currentFiles);
  const base = readLineCounts(baseLines.stdout, `${commit}:`, new Set(baseFiles));

  const current = new Map([
    ...readLineCounts(trackedLines.stdout, '', known),
    ...readLineCounts(otherLines.stdout, '', known),
  ]);

  return [
    ...crowdedFolderProblems(baseFiles, currentFiles, reference),
    ...largeFileProblems(base, current, largeFiles, reference),
  ];
});
