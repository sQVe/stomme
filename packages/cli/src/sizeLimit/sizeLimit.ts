import { posix } from 'node:path';

import { Effect } from 'effect';
import type { PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { configFile } from '../config/config.ts';
import { isSkippedFolder } from '../fileName/fileName.ts';
import { runGit } from '../git.ts';
import type { Problem } from '../problem.ts';
import { crowdedFolderProblems } from './crowdedFolder.ts';

// One `ls-tree -z` entry of a regular file. Links and submodules have other modes.
const treeFile = /^100\d{3} blob [\da-f]+\t(?<path>.*)$/su;

// `readSourceFiles` skips these folders in the working tree.
const isInSkippedFolder = (path: string): boolean =>
  posix
    .dirname(path)
    .split('/')
    .some((name) => name !== '.' && isSkippedFolder(name));

const treePaths = (output: string): string[] => {
  const paths = output.split('\0').flatMap((entry) => treeFile.exec(entry)?.groups?.path ?? []);

  return paths.filter((path) => !isInSkippedFolder(path));
};

// Compares the project with the commit the change forked from. `files` are the project's files from
// `readSourceFiles`, which also lists files that Git ignores, such as build output. Those have no
// counterpart in the commit, so they do not count.
export const checkSizeLimits = Effect.fn('checkSizeLimits')(function* (
  root: string,
  files: readonly string[],
  commit: string,
  reference: string,
): Effect.fn.Return<
  Problem[],
  PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
> {
  const tree = yield* runGit(root, ['ls-tree', '-r', '-z', commit]);

  const listed = yield* runGit(root, [
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
  ]);

  if (tree.exitCode !== 0 || listed.exitCode !== 0) {
    const message = `cannot compare the working tree with \`${reference}\``;

    return [{ rule: 'crowded-folder', path: reference, message }];
  }

  const baseFiles = treePaths(tree.stdout);

  // The commit has no project here to compare with: this change adopts stomme or moves the project.
  if (!baseFiles.includes(configFile)) {
    return [];
  }

  const known = new Set(listed.stdout.split('\0'));
  const currentFiles = files.filter((path) => known.has(path));

  return crowdedFolderProblems(baseFiles, currentFiles, reference);
});
