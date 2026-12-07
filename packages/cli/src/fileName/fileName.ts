import { posix } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import type { Problem } from '../problem.ts';
import { nounFamilies } from './nounFamilies.ts';
import type { NounFamily } from './nounFamilies.ts';
import {
  catchAllNameProblems,
  classCandidates,
  entryOutsideProblems,
  exportsOwnClass,
  fileCaseProblems,
  folderNounProblems,
  indexFileProblems,
  testFileNameProblems,
} from './problems.ts';
import { readSourceFiles } from './sourceFiles.ts';

export type { NounFamily } from './nounFamilies.ts';

const readClassFiles = Effect.fn('readClassFiles')(function* (
  root: string,
  files: readonly string[],
): Effect.fn.Return<Set<string>, PlatformError.PlatformError, FileSystem.FileSystem> {
  const fileSystem = yield* FileSystem.FileSystem;
  const classFiles = new Set<string>();

  for (const path of classCandidates(files)) {
    const text = yield* fileSystem.readFileString(posix.join(root, path));

    if (exportsOwnClass(path, text)) {
      classFiles.add(path);
    }
  }

  return classFiles;
});

// `layers` are the layers `stomme.toml` selects. The react layer names its components in
// PascalCase, so it takes `.tsx` files out of the file-case rule.
export const checkFileNames = Effect.fn('checkFileNames')(function* (
  root: string,
  layers: readonly string[],
): Effect.fn.Return<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> {
  const files = yield* readSourceFiles(root);
  const classFiles = yield* readClassFiles(root, files);
  const componentLayer = layers.includes('react');

  return [
    ...folderNounProblems(files),
    ...entryOutsideProblems(files),
    ...indexFileProblems(files),
    ...testFileNameProblems(files),
    ...catchAllNameProblems(files),
    ...fileCaseProblems(files, classFiles, componentLayer),
  ];
});

export const findNounFamilies = (
  root: string,
): Effect.Effect<NounFamily[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.map(readSourceFiles(root), nounFamilies);
