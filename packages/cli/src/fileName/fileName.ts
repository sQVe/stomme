import { posix } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { componentExtensions, skippedCaseExtensions } from '../layer.ts';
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
import { isSkippedError, readSourceFiles } from './sourceFiles.ts';

export type { NounFamily } from './nounFamilies.ts';
export { isSkippedFolder, isTypeScript, readSourceFiles } from './sourceFiles.ts';

const readClassFiles = Effect.fn('readClassFiles')(function* (
  root: string,
  files: readonly string[],
  extensions: ReadonlySet<string>,
  skipped: ReadonlySet<string>,
): Effect.fn.Return<Set<string>, PlatformError.PlatformError, FileSystem.FileSystem> {
  const fileSystem = yield* FileSystem.FileSystem;
  const classFiles = new Set<string>();

  // A file the user cannot read, or one removed since the walk, exports no class this check can see.
  for (const path of classCandidates(files, extensions, skipped)) {
    const text = yield* fileSystem
      .readFileString(posix.join(root, path))
      .pipe(Effect.catchIf(isSkippedError, () => Effect.succeed('')));

    if (exportsOwnClass(path, text)) {
      classFiles.add(path);
    }
  }

  return classFiles;
});

// `files` are the project's files from `readSourceFiles`, and `layers` are the layers
// `stomme.toml` selects.
export const checkFileNames = Effect.fn('checkFileNames')(function* (
  root: string,
  files: readonly string[],
  layers: readonly string[],
): Effect.fn.Return<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> {
  const extensions = componentExtensions(layers);
  const skipped = skippedCaseExtensions(layers);
  const classFiles = yield* readClassFiles(root, files, extensions, skipped);

  return [
    ...folderNounProblems(files),
    ...entryOutsideProblems(files),
    ...indexFileProblems(files),
    ...testFileNameProblems(files),
    ...catchAllNameProblems(files),
    ...fileCaseProblems(files, classFiles, extensions, skipped),
  ];
});

export const findNounFamilies = (
  root: string,
): Effect.Effect<NounFamily[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.map(readSourceFiles(root), nounFamilies);
