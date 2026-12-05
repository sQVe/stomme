import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import type { Problem } from '../problem.ts';
import { adrNumber, isMisnamedAdr } from './adrFile.ts';
import type { AdrFile } from './adrFile.ts';
import { fileNameProblems, findAdrProblems, indexFile } from './adrProblems.ts';

// Follows symbolic links, so a link to a file counts and a broken link fails with the platform error.
const isRegularFile = (path: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const info = yield* fileSystem.stat(path);

    return info.type === 'File';
  });

const isAdrCandidate = (name: string) => adrNumber(name) !== undefined || isMisnamedAdr(name);

// Only a regular file, or a link to one, is an ADR. A directory with an ADR's name is ignored.
const adrNames = (directory: string, names: readonly string[]) =>
  Effect.gen(function* () {
    const regularNames: string[] = [];

    for (const name of names) {
      if (isAdrCandidate(name) && (yield* isRegularFile(join(directory, name)))) {
        regularNames.push(name);
      }
    }

    return regularNames;
  });

const readAdrFiles = (directory: string, names: readonly string[]) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const files: AdrFile[] = [];

    for (const name of names) {
      const number = adrNumber(name);

      if (number !== undefined) {
        const text = yield* fileSystem.readFileString(join(directory, name));

        files.push({ name, number, text });
      }
    }

    return files;
  });

// A project without an ADR index has no ADR rules to keep.
export const checkAdrs = (
  root: string,
  folder: string,
): Effect.Effect<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const directory = join(root, folder);
    const indexPath = join(directory, indexFile);
    const indexExists = yield* fileSystem.exists(indexPath);

    if (!indexExists || !(yield* isRegularFile(indexPath))) {
      return [];
    }

    const indexText = yield* fileSystem.readFileString(indexPath);
    const entries = yield* fileSystem.readDirectory(directory);
    const names = yield* adrNames(directory, entries.toSorted());
    const files = yield* readAdrFiles(directory, names);

    return [...fileNameProblems(folder, names), ...findAdrProblems(folder, files, indexText)];
  });
