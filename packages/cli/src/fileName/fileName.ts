import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';

import type { Problem } from '../problem.ts';
import { nounFamilies } from './nounFamilies.ts';
import type { NounFamily } from './nounFamilies.ts';
import {
  entryOutsideProblems,
  folderNounProblems,
  indexFileProblems,
  testFileNameProblems,
} from './problems.ts';
import { readSourceTree } from './sourceTree.ts';

export type { NounFamily } from './nounFamilies.ts';

export const checkFileNames = (
  root: string,
): Effect.Effect<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.map(readSourceTree(root), (tree) => [
    ...folderNounProblems(tree),
    ...entryOutsideProblems(tree),
    ...indexFileProblems(tree),
    ...testFileNameProblems(tree),
  ]);

export const findNounFamilies = (
  root: string,
): Effect.Effect<NounFamily[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.map(readSourceTree(root), nounFamilies);
