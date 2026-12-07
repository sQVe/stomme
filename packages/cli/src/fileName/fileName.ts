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
import { readSourceFiles } from './sourceFiles.ts';

export type { NounFamily } from './nounFamilies.ts';

export const checkFileNames = (
  root: string,
): Effect.Effect<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.map(readSourceFiles(root), (files) => [
    ...folderNounProblems(files),
    ...entryOutsideProblems(files),
    ...indexFileProblems(files),
    ...testFileNameProblems(files),
  ]);

export const findNounFamilies = (
  root: string,
): Effect.Effect<NounFamily[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.map(readSourceFiles(root), nounFamilies);
