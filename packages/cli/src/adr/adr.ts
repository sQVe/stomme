import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import type { Problem } from '../problem.ts';
import { adrNumber } from './adrFile.ts';
import type { AdrFile } from './adrFile.ts';
import { fileNameProblems, findAdrProblems, indexFile } from './adrProblems.ts';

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
    const hasIndex = yield* fileSystem.exists(indexPath);

    if (!hasIndex) {
      return [];
    }

    const indexText = yield* fileSystem.readFileString(indexPath);
    const entries = yield* fileSystem.readDirectoryEntries(directory);
    const fileEntries = entries.filter((entry) => entry.type !== 'Directory');
    const names = fileEntries.map((entry) => entry.name).toSorted();
    const files = yield* readAdrFiles(directory, names);

    return [...fileNameProblems(folder, names), ...findAdrProblems(folder, files, indexText)];
  });
